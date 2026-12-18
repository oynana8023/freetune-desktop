import type { CSSProperties } from "react";

export const LYRIC_COLOR_PRESETS: { label: string; value: string | null }[] = [
  { label: "跟随主题", value: null },
  { label: "墨色", value: "#1f2a26" },
  { label: "靛蓝", value: "#3d5a80" },
  { label: "松绿", value: "#2f6b55" },
  { label: "暖棕", value: "#8a5a3c" },
  { label: "梅红", value: "#a34a68" },
];

interface Props {
  value: string | null;
  onChange: (value: string | null) => void;
}

export function LyricColorPicker({ value, onChange }: Props) {
  const current = value ? value.toLowerCase() : null;
  return (
    <div className="lyric-color-picker" role="group" aria-label="歌词颜色">
      {LYRIC_COLOR_PRESETS.map((preset) => {
        const presetValue = preset.value ? preset.value.toLowerCase() : null;
        const active = current === presetValue;
        return (
          <button
            key={preset.label}
            type="button"
            className={`lyric-color-swatch${preset.value ? "" : " is-auto"}${active ? " is-active" : ""}`}
            style={preset.value ? ({ "--swatch": preset.value } as CSSProperties) : undefined}
            onClick={() => onChange(preset.value)}
            aria-label={`歌词颜色：${preset.label}`}
            aria-pressed={active}
            title={preset.label}
          />
        );
      })}
    </div>
  );
}
