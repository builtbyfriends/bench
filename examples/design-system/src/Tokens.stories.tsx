import { definePreview } from "@builtbyfriends/bench"
import tokens from "../tokens/tokens.json"

const preview = definePreview({})

const meta = preview.meta({
  title: "Tokens/Design Tokens",
  parameters: { layout: "fullscreen" }
})

export default meta

export const Overview = meta.story({
  render: () => (
    <div className="ds-token-board">
      <section className="ds-token-group">
        <h3 className="ds-token-heading">Colors</h3>
        <div className="ds-swatch-grid">
          {Object.keys(tokens.color).map((name) => (
            <div key={name} className="ds-swatch">
              <div className="ds-swatch-chip" style={{ background: `var(--ds-${name})` }} />
              <span className="ds-swatch-name">--ds-{name}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="ds-token-group">
        <h3 className="ds-token-heading">Spacing</h3>
        <div className="ds-scale-row">
          {Object.entries(tokens.space).map(([key, value]) => (
            <div key={key} className="ds-scale-item">
              <span className="ds-space-bar" style={{ inlineSize: value }} />
              <span>
                --ds-space-{key} ({value})
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="ds-token-group">
        <h3 className="ds-token-heading">Radii</h3>
        <div className="ds-scale-row">
          {Object.entries(tokens.radius).map(([key, value]) => (
            <div key={key} className="ds-scale-item">
              <span className="ds-radius-box" style={{ borderRadius: value }} />
              <span>
                --ds-radius-{key} ({value})
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
})
