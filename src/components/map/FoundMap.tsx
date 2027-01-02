import type { Part } from '../../view';
import { Icon } from '../ui/Icon';
import { ItemIcon } from '../ui/ItemIcon';

type FoundMapView = NonNullable<Part<'save'>['pick']>['map'];

/** Where the factories in a save stand. Everything on it is in the list as well, so the keyboard skips the pins. */
export function FoundMap({ map }: { map: FoundMapView }) {
  const { view } = map;
  return (
    <div class="found-map" style={{ width: `${map.width}px`, height: `${map.height}px` }}>
      <div class="map" ref={map.ref}>
        <canvas ref={map.canvasRef} aria-hidden="true" />
        <div class="map-layer" style={{ transform: `translate(${view.x.toFixed(1)}px, ${view.y.toFixed(1)}px)` }}>
          <svg class="map-lines" width="1" height="1" fill="none" stroke-linecap="round" aria-hidden="true">
            {map.nodes.map((n) => (
              <path key={n.index} d={n.line} stroke={n.color} stroke-width="2" />
            ))}
            <g transform={`scale(${view.k})`} stroke-width={map.dotSize}>
              {map.dots.map((d) => (
                <path key={d.id} class={`found-dots ${d.isShown ? 'on' : ''}`} d={d.path} />
              ))}
            </g>
            {map.nodes.map((n) => (
              <circle key={n.index} cx={n.x} cy={n.y} r="6" fill={n.color} stroke="var(--tile)" stroke-width="2" />
            ))}
          </svg>
          {map.known.map((f) => (
            <span key={f.id} class="pin dot faint" style={{ left: `${f.x}px`, top: `${f.y}px` }}>
              <span class="clip">{f.name}</span>
            </span>
          ))}
          {map.pins.map((pin) => {
            const classes = [
              'pin',
              pin.isShown ? 'up mine' : pin.isClose ? 'up bare' : 'dot',
              pin.isClose && 'over',
              !pin.isOn && 'planned',
            ];
            return (
              <button
                key={pin.id}
                type="button"
                class={classes.filter(Boolean).join(' ')}
                onClick={pin.show}
                tabIndex={-1}
                aria-label={pin.label}
                style={{ left: `${pin.x}px`, top: `${pin.y}px` }}
              >
                {pin.isClose && pin.isOn && <Icon name="tick" />}
                {(pin.isShown || pin.isClose) && pin.icons.map((icon) => <ItemIcon key={icon} at={icon} size={26} />)}
                <span class="clip">{pin.name}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div class="stage-controls float">
        <button type="button" class="ghost tool" onClick={map.zoomOut} aria-label="Zoom out">
          <Icon name="minus" />
        </button>
        <button type="button" class="ghost tool" onClick={map.zoomIn} aria-label="Zoom in">
          <Icon name="plus" />
        </button>
        <button type="button" class="ghost tool" onClick={map.showAll}>
          All
        </button>
        {map.showHome && (
          <button type="button" class="ghost tool" onClick={map.showHome}>
            Factory
          </button>
        )}
      </div>
    </div>
  );
}
