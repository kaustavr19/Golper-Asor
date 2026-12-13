import { CloudRain, Download, Info, Moon, Share, Sparkles, Radio, Check } from "lucide-react";
import { CHANNELS, type ChannelId } from "../catalogue";
import type { SleepMode } from "../hooks/useSleepTimer";
import type { QualitySetting } from "../quality";
import { useInstallPrompt } from "../hooks/useInstallPrompt";
import { haptic } from "../haptics";

// The More tab: night-listening settings, visual effects, install and about.

const SLEEP_OPTIONS: { value: SleepMode; label: string }[] = [
  { value: "off", label: "Off" },
  { value: 15, label: "15 min" },
  { value: 30, label: "30 min" },
  { value: 60, label: "1 hour" },
  { value: "story", label: "End of story" },
];
const EFFECT_OPTIONS: { value: QualitySetting; label: string; hint: string }[] = [
  { value: "auto", label: "Auto", hint: "Lighter effects if this device struggles" },
  { value: "full", label: "Full", hint: "Every animation and blur" },
  { value: "lite", label: "Lite", hint: "Smoothest on older phones" },
];

interface MorePageProps {
  channelId: ChannelId;
  onSelectChannel: (channelId: ChannelId) => void;
  rainOn: boolean;
  onToggleRain: () => void;
  sleepMode: SleepMode;
  sleepRemaining: string;
  onSleep: (mode: SleepMode) => void;
  effectsSetting: QualitySetting;
  effectsQuality: "full" | "lite";
  onEffects: (setting: QualitySetting) => void;
  onAbout: () => void;
}

export function MorePage({
  channelId, onSelectChannel, rainOn, onToggleRain, sleepMode, sleepRemaining, onSleep,
  effectsSetting, effectsQuality, onEffects, onAbout,
}: MorePageProps) {
  const install = useInstallPrompt();

  return (
    <div className="more-page">
      <header className="page-header"><h1>More</h1></header>

      <section className="settings-group" aria-label="Station">
        <h2><Radio size={14} /> Station</h2>
        <div className="segmented" role="radiogroup" aria-label="Station">
          {CHANNELS.map((channel) => (
            <button key={channel.id} type="button" role="radio" aria-checked={channel.id === channelId} className={channel.id === channelId ? "active" : ""} onClick={() => { haptic(); onSelectChannel(channel.id); }}>
              <small>{channel.frequency}</small>{channel.shortLabel}
            </button>
          ))}
        </div>
      </section>

      <section className="settings-group" aria-label="Night listening">
        <h2><Moon size={14} /> Night listening</h2>
        <button type="button" className="settings-row" role="switch" aria-checked={rainOn} onClick={() => { haptic(); onToggleRain(); }}>
          <CloudRain size={18} />
          <span><strong>Rain under the story</strong><small>Soft rainfall mixed beneath the broadcast</small></span>
          <i className={`toggle${rainOn ? " on" : ""}`} aria-hidden="true" />
        </button>
        <div className="settings-row static">
          <Moon size={18} />
          <span><strong>Sleep timer</strong><small>{sleepMode === "off" ? "Fades the story out and stops" : sleepRemaining}</small></span>
        </div>
        <div className="chip-row" role="radiogroup" aria-label="Sleep timer">
          {SLEEP_OPTIONS.map((option) => (
            <button key={String(option.value)} type="button" role="radio" aria-checked={sleepMode === option.value} className={sleepMode === option.value ? "active" : ""} onClick={() => { haptic(); onSleep(option.value); }}>
              {option.label}
            </button>
          ))}
        </div>
      </section>

      <section className="settings-group" aria-label="Visual effects">
        <h2><Sparkles size={14} /> Visual effects</h2>
        {EFFECT_OPTIONS.map((option) => (
          <button key={option.value} type="button" className="settings-row" role="radio" aria-checked={effectsSetting === option.value} onClick={() => { haptic(); onEffects(option.value); }}>
            <span><strong>{option.label}{option.value === "auto" && effectsSetting === "auto" ? ` · using ${effectsQuality}` : ""}</strong><small>{option.hint}</small></span>
            {effectsSetting === option.value && <Check size={18} className="settings-check" />}
          </button>
        ))}
      </section>

      <section className="settings-group" aria-label="App">
        <h2><Download size={14} /> App</h2>
        {install.state === "available" && (
          <button type="button" className="settings-row" onClick={() => void install.install()}>
            <Download size={18} />
            <span><strong>Install গল্পের আসর</strong><small>Add it to your home screen and open it like an app</small></span>
          </button>
        )}
        {install.state === "ios" && (
          <div className="settings-row static">
            <Share size={18} />
            <span><strong>Add to Home Screen</strong><small>In Safari, tap Share, then “Add to Home Screen”</small></span>
          </div>
        )}
        {install.state === "installed" && (
          <div className="settings-row static">
            <Check size={18} />
            <span><strong>Installed</strong><small>You’re using the home-screen app</small></span>
          </div>
        )}
        {install.state === "unsupported" && (
          <div className="settings-row static">
            <Download size={18} />
            <span><strong>Install</strong><small>Use your browser’s menu to add this site to your home screen</small></span>
          </div>
        )}
        <button type="button" className="settings-row" onClick={onAbout}>
          <Info size={18} />
          <span><strong>About this website</strong><small>Unofficial fan tribute · audio streams from YouTube</small></span>
        </button>
      </section>
    </div>
  );
}
