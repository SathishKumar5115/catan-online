import {
  RESOURCES,
  type PublicGameEventPayload,
  type PublicLogEntry,
  type Resource,
  type ResourceMap,
  type SeatColor,
} from '@catan/shared';

export interface SeatLookupEntry {
  readonly seat: number;
  readonly name: string;
  readonly color: SeatColor;
}

export interface ResourceAmountChip {
  readonly resource: Resource;
  readonly count: number;
}

export interface FormattedLogLine {
  readonly id: string;
  readonly turn: number;
  readonly actorSeat: number | null;
  readonly actorName: string | null;
  readonly actorColor: SeatColor | null;
  readonly text: string;
  readonly chips?: readonly ResourceAmountChip[];
  readonly hiddenCardIcon?: boolean;
  readonly dice?: readonly [number, number];
  readonly secondaryChips?: readonly ResourceAmountChip[];
  readonly secondaryLabel?: string;
}

export function resourceMapToChips(
  map: Readonly<ResourceMap>,
): ResourceAmountChip[] {
  const out: ResourceAmountChip[] = [];
  for (const r of RESOURCES) {
    const count = map[r];
    if (count > 0) {
      out.push({ resource: r, count });
    }
  }
  return out;
}

export function formatResourceListText(map: Readonly<ResourceMap>): string {
  const chips = resourceMapToChips(map);
  if (chips.length === 0) return 'nothing';
  return chips.map((c) => `${c.count} ${c.resource}`).join(', ');
}

function seatName(
  seat: number,
  seats: ReadonlyMap<number, SeatLookupEntry>,
  viewerSeat: number | null,
): string {
  if (viewerSeat !== null && seat === viewerSeat) return 'you';
  return seats.get(seat)?.name ?? `Seat ${seat + 1}`;
}

function seatActorName(
  seat: number,
  seats: ReadonlyMap<number, SeatLookupEntry>,
): string {
  return seats.get(seat)?.name ?? `Seat ${seat + 1}`;
}

function seatColor(
  seat: number,
  seats: ReadonlyMap<number, SeatLookupEntry>,
): SeatColor | null {
  return seats.get(seat)?.color ?? null;
}

/**
 * Pure log formatter for every `PublicGameEventPayload` type.
 * Returns one or more display lines (e.g., production emits one line per player
 * who received cards plus a short line for any bank shortage).
 */
export function formatLogEntry(
  entry: PublicLogEntry,
  seats: ReadonlyMap<number, SeatLookupEntry>,
  viewerSeat: number | null,
): FormattedLogLine[] {
  const p: PublicGameEventPayload = entry.payload;
  const baseId = String(entry.id);

  switch (p.type) {
    case 'gameStarted':
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: null,
          actorName: null,
          actorColor: null,
          text: `Game started (${p.seats} players, ${p.layout === 'ext56' ? '5-6 board' : 'base board'}).`,
        },
      ];

    case 'setupSettlement': {
      const chips = resourceMapToChips(p.resources);
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text:
            chips.length > 0
              ? `${name} placed a settlement and got ${formatResourceListText(p.resources)}.`
              : `${name} placed a settlement.`,
          chips: chips.length > 0 ? chips : undefined,
        },
      ];
    }

    case 'setupRoad': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} placed a starting road.`,
        },
      ];
    }

    case 'diceRolled': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} rolled ${p.total}.`,
          dice: [p.die1, p.die2],
        },
      ];
    }

    case 'production': {
      const lines: FormattedLogLine[] = [];
      const payoutSeats = Object.keys(p.payouts)
        .map(Number)
        .sort((a, b) => a - b);
      for (const s of payoutSeats) {
        const resMap = p.payouts[s];
        if (!resMap) continue;
        const chips = resourceMapToChips(resMap);
        if (chips.length === 0) continue;
        const name = seatActorName(s, seats);
        lines.push({
          id: `${baseId}-p-${s}`,
          turn: entry.turn,
          actorSeat: s,
          actorName: name,
          actorColor: seatColor(s, seats),
          text: `${name} got ${formatResourceListText(resMap)}.`,
          chips,
        });
      }
      if (p.shortages.length > 0) {
        lines.push({
          id: `${baseId}-shortage`,
          turn: entry.turn,
          actorSeat: null,
          actorName: null,
          actorColor: null,
          text: `Bank shortage: no ${p.shortages.join(', ')} paid.`,
        });
      }
      return lines;
    }

    case 'discarded': {
      const name = seatActorName(p.seat, seats);
      const chips = resourceMapToChips(p.cards);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} discarded ${formatResourceListText(p.cards)}.`,
          chips,
        },
      ];
    }

    case 'robberMoved': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} moved the robber.`,
        },
      ];
    }

    case 'steal': {
      const thiefName = seatActorName(p.thief, seats);
      const victimLabel = seatName(p.victim, seats, viewerSeat);
      if (p.resource) {
        return [
          {
            id: baseId,
            turn: entry.turn,
            actorSeat: p.thief,
            actorName: thiefName,
            actorColor: seatColor(p.thief, seats),
            text: `${thiefName} stole 1 ${p.resource} from ${victimLabel}.`,
            chips: [{ resource: p.resource, count: 1 }],
          },
        ];
      }
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.thief,
          actorName: thiefName,
          actorColor: seatColor(p.thief, seats),
          text: `${thiefName} stole a card from ${victimLabel}.`,
          hiddenCardIcon: true,
        },
      ];
    }

    case 'builtRoad': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: p.free
            ? `${name} placed a free road.`
            : `${name} built a road.`,
        },
      ];
    }

    case 'builtSettlement': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} built a settlement.`,
        },
      ];
    }

    case 'upgradedCity': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} upgraded to a city.`,
        },
      ];
    }

    case 'boughtDevCard': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} bought a development card.`,
        },
      ];
    }

    case 'playedKnight': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} played a Knight (${p.knightsPlayed} played).`,
        },
      ];
    }

    case 'playedRoadBuilding': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} played Road Building.`,
        },
      ];
    }

    case 'playedYearOfPlenty': {
      const name = seatActorName(p.seat, seats);
      const counts: Record<Resource, number> = {
        lumber: 0,
        brick: 0,
        wool: 0,
        grain: 0,
        ore: 0,
      };
      for (const r of p.resources) counts[r]++;
      const chips = resourceMapToChips(counts);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} played Year of Plenty for ${formatResourceListText(counts)}.`,
          chips,
        },
      ];
    }

    case 'playedMonopoly': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} played Monopoly on ${p.resource} (took ${p.totalTaken}).`,
          chips:
            p.totalTaken > 0
              ? [{ resource: p.resource, count: p.totalTaken }]
              : undefined,
        },
      ];
    }

    case 'bankTrade': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} traded ${p.giveCount} ${p.give} to bank for 1 ${p.receive}.`,
          chips: [{ resource: p.give, count: p.giveCount }],
          secondaryLabel: 'for',
          secondaryChips: [{ resource: p.receive, count: 1 }],
        },
      ];
    }

    case 'tradeProposed': {
      const name = seatActorName(p.fromSeat, seats);
      const askParts: string[] = [];
      const askText = formatResourceListText(p.ask);
      if (askText !== 'nothing') askParts.push(askText);
      if (p.askWildcard > 0) askParts.push(`${p.askWildcard} any`);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.fromSeat,
          actorName: name,
          actorColor: seatColor(p.fromSeat, seats),
          text: `${name} offered ${formatResourceListText(p.give)} for ${askParts.join(', ') || 'nothing'}.`,
          chips: resourceMapToChips(p.give),
          secondaryLabel: 'for',
          secondaryChips: resourceMapToChips(p.ask),
        },
      ];
    }

    case 'tradeResponded': {
      const name = seatActorName(p.seat, seats);
      if (p.response === 'accepted') {
        return [
          {
            id: baseId,
            turn: entry.turn,
            actorSeat: p.seat,
            actorName: name,
            actorColor: seatColor(p.seat, seats),
            text: `${name} accepted the trade offer.`,
          },
        ];
      }
      if (p.response === 'declined') {
        return [
          {
            id: baseId,
            turn: entry.turn,
            actorSeat: p.seat,
            actorName: name,
            actorColor: seatColor(p.seat, seats),
            text: `${name} declined the trade offer.`,
          },
        ];
      }
      if (typeof p.response === 'object' && 'counter' in p.response) {
        return [
          {
            id: baseId,
            turn: entry.turn,
            actorSeat: p.seat,
            actorName: name,
            actorColor: seatColor(p.seat, seats),
            text: `${name} countered: gives ${formatResourceListText(p.response.counter.give)} for ${formatResourceListText(p.response.counter.ask)}.`,
            chips: resourceMapToChips(p.response.counter.give),
            secondaryLabel: 'for',
            secondaryChips: resourceMapToChips(p.response.counter.ask),
          },
        ];
      }
      return [];
    }

    case 'tradeCompleted': {
      const fromName = seatActorName(p.fromSeat, seats);
      const partnerName = seatActorName(p.partnerSeat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.fromSeat,
          actorName: fromName,
          actorColor: seatColor(p.fromSeat, seats),
          text: `${fromName} traded ${formatResourceListText(p.fromGave)} with ${partnerName} for ${formatResourceListText(p.partnerGave)}.`,
          chips: resourceMapToChips(p.fromGave),
          secondaryLabel: 'for',
          secondaryChips: resourceMapToChips(p.partnerGave),
        },
      ];
    }

    case 'tradeCancelled': {
      const name = seatActorName(p.fromSeat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.fromSeat,
          actorName: name,
          actorColor: seatColor(p.fromSeat, seats),
          text: `${name} cancelled the trade offer.`,
        },
      ];
    }

    case 'longestRoadChanged': {
      if (p.holder === null) {
        return [
          {
            id: baseId,
            turn: entry.turn,
            actorSeat: null,
            actorName: null,
            actorColor: null,
            text: 'Longest Road was set aside (tie).',
          },
        ];
      }
      const name = seatActorName(p.holder, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.holder,
          actorName: name,
          actorColor: seatColor(p.holder, seats),
          text: `${name} claimed Longest Road (${p.length}).`,
        },
      ];
    }

    case 'largestArmyChanged': {
      if (p.holder === null) {
        return [
          {
            id: baseId,
            turn: entry.turn,
            actorSeat: null,
            actorName: null,
            actorColor: null,
            text: 'Largest Army was set aside.',
          },
        ];
      }
      const name = seatActorName(p.holder, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.holder,
          actorName: name,
          actorColor: seatColor(p.holder, seats),
          text: `${name} claimed Largest Army (${p.length} knights).`,
        },
      ];
    }

    case 'turnEnded': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} ended their turn.`,
        },
      ];
    }

    case 'pairedActionStarted': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name}'s Paired Players build turn began.`,
        },
      ];
    }

    case 'pairedActionEnded': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} ended their build turn.`,
        },
      ];
    }

    case 'specialBuildStarted': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name}'s Special Build phase began.`,
        },
      ];
    }

    case 'specialBuildEnded': {
      const name = seatActorName(p.seat, seats);
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.seat,
          actorName: name,
          actorColor: seatColor(p.seat, seats),
          text: `${name} ended Special Build.`,
        },
      ];
    }

    case 'gameOver': {
      const name = seatActorName(p.winner, seats);
      const pts = p.points[p.winner] ?? 10;
      return [
        {
          id: baseId,
          turn: entry.turn,
          actorSeat: p.winner,
          actorName: name,
          actorColor: seatColor(p.winner, seats),
          text: `${name} won the game with ${pts} victory points!`,
        },
      ];
    }
  }
}

export function formatAllLogEntries(
  log: readonly PublicLogEntry[],
  seats: ReadonlyMap<number, SeatLookupEntry>,
  viewerSeat: number | null,
): FormattedLogLine[] {
  const out: FormattedLogLine[] = [];
  for (const entry of log) {
    out.push(...formatLogEntry(entry, seats, viewerSeat));
  }
  return out;
}
