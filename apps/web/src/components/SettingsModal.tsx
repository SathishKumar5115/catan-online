import type { PlayerPreferences } from '../lib/player-settings.js';

interface SettingsModalProps {
  prefs: PlayerPreferences;
  onUpdate: (patch: Partial<PlayerPreferences>) => void;
  onClose: () => void;
}

const SHORTCUTS: readonly [string, string][] = [
  ['Space', 'Roll dice or End turn'],
  ['T', 'Open Trade composer'],
  ['B', 'Buy development card'],
  ['R', 'Build Road'],
  ['S', 'Build Settlement'],
  ['C', 'Upgrade City'],
  ['D', 'Open Development cards'],
  ['F', 'Fit board to view'],
  ['M', 'Mute / unmute audio'],
  ['Esc', 'Cancel placement or close sheet'],
];

export function SettingsModal({
  prefs,
  onUpdate,
  onClose,
}: SettingsModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-slate-300 bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-extrabold text-slate-900">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg px-2.5 py-1 text-lg font-bold text-slate-500 hover:bg-slate-100"
          >
            ×
          </button>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <label
                htmlFor="settings-volume"
                className="text-sm font-bold text-slate-800"
              >
                Sound volume ({prefs.muted ? 'Muted' : `${prefs.volumePercent}%`})
              </label>
              <button
                type="button"
                onClick={() => onUpdate({ muted: !prefs.muted })}
                className={`rounded-lg px-3 py-1 text-xs font-extrabold ${
                  prefs.muted
                    ? 'bg-red-100 text-red-700'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {prefs.muted ? 'Unmute' : 'Mute'}
              </button>
            </div>
            <input
              id="settings-volume"
              type="range"
              min={0}
              max={100}
              value={prefs.muted ? 0 : prefs.volumePercent}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdate({ volumePercent: v, muted: v === 0 });
              }}
              className="w-full accent-sky-600"
            />
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 p-3.5">
            <div>
              <div className="text-sm font-bold text-slate-800">Low motion</div>
              <div className="text-xs text-slate-500">
                Disables dice, card flight, build, and pulse animations.
              </div>
            </div>
            <input
              type="checkbox"
              checked={prefs.reduceMotion}
              onChange={(e) => onUpdate({ reduceMotion: e.target.checked })}
              className="h-5 w-5 accent-sky-600"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 p-3.5">
            <div>
              <div className="text-sm font-bold text-slate-800">
                Colour-blind palette
              </div>
              <div className="text-xs text-slate-500">
                Uses high-contrast Okabe-Ito seat fills alongside shape marks.
              </div>
            </div>
            <input
              type="checkbox"
              data-testid="colorblind-toggle"
              checked={prefs.colorBlind}
              onChange={(e) => onUpdate({ colorBlind: e.target.checked })}
              className="h-5 w-5 accent-sky-600"
            />
          </label>

          <div className="rounded-xl border border-slate-200 p-3.5">
            <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-600">
              Keyboard shortcuts
            </h3>
            <div className="grid grid-cols-1 gap-1.5 text-xs">
              {SHORTCUTS.map(([key, desc]) => (
                <div
                  key={key}
                  className="flex items-center justify-between text-slate-700"
                >
                  <span>{desc}</span>
                  <kbd className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-800">
                    {key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
