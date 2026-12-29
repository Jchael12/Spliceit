import { Check, RotateCcw, Save } from "lucide-react";
import { Button, Switch } from "@plop-ui/react";
import { defaults, fonts, palettes, surfaces } from "../lib/appearance";

function Choices({ title, items, value, onChange, children }) {
  return (
    <fieldset className="mt-5 min-w-0">
      <legend className="paper-ink mb-2 text-sm font-bold">{title}</legend>
      <div className={items === palettes ? "grid grid-cols-4 gap-2" : items === fonts ? "grid grid-cols-2 gap-2 sm:grid-cols-3" : "grid grid-cols-3 gap-2"}>
        {Object.entries(items).map(([key, item]) => (
          <button key={key} type="button" aria-pressed={value === key}
            className="appearance-choice" onClick={() => onChange(key)}>
            {children?.(key, item)}
            {Array.isArray(item) ? item[0] : item}
            {key === value && (
              <span className="appearance-check" aria-hidden="true">
                <Check size={13} strokeWidth={3} />
              </span>
            )}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default function Appearance({form, update, reset, theme}) {
  return (
    <>
      <p className="paper-soft mt-1 text-[13px]">
        Preview changes here, then save to use them across your devices.
      </p>
      <Choices title="Color palette" items={palettes} value={form.palette}
        onChange={value => update("palette", value)}>
        {(_, colors) => (
          <span className="flex h-7 w-full overflow-hidden rounded-lg" aria-hidden="true">
            {colors.slice(1,5).map(color => (
              <span key={color} className="flex-1" style={{background: color}} />
            ))}
          </span>
        )}
      </Choices>
      {theme !== "amoled" && <Choices title="Background" items={surfaces} value={form.surface}
        onChange={value => update("surface", value)}>
        {key => (
          <span aria-hidden="true" data-plop-surface={key}
            data-plop-theme={theme === "system" ? undefined : theme}
            className="plop-surface h-9 w-full rounded-lg border border-current/20" />
        )}
      </Choices>}
      <Choices title="Font" items={fonts} value={form.typeface}
        onChange={value => update("typeface", value)}>
        {key => (
          <span aria-hidden="true" data-typeface={key}
            style={{fontFamily: key === "sketch" ? "Sketchpop, cursive" : "var(--plop-font-body)"}}
            className="text-xl">Aa</span>
        )}
      </Choices>
      <a href="/credits#fonts" target="_blank" rel="noopener noreferrer" className="paper-soft mt-2 inline-block text-xs underline">Font credits and licenses ↗</a>
      <div className="mt-5">
        <Switch checked={form.reduceMotion} color="mint"
          onCheckedChange={checked => update("reduceMotion", checked)}>
          Reduce motion
        </Switch>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="plain" size="sm" iconLeft={<RotateCcw size={15} />}
          onClick={() => reset(defaults)}>Restore defaults</Button>
        <Button type="submit" variant="tomato" size="sm" iconLeft={<Save size={15} />}>
          Save changes
        </Button>
      </div>
    </>
  );
}
