import type { Item, Part } from '../../view';
import { onArrowKey } from '../ui/events';
import { Places } from './PlanOnMap';
import { Pointers } from './Pointers';
import { Faces } from '../ui/Faces';
import { Icon } from '../ui/Icon';
import { ItemIcon } from '../ui/ItemIcon';

export type MapView = Part<'map'>;

export function FactoryMap({ map }: { map: MapView }) {
  const { view, tip, scale } = map;
  const mine = map.pins.filter((p) => p.isMine);
  const others = map.pins.filter((p) => !p.isMine);
  return (
    <div class="stage" style={{ height: `${map.height}px` }}>
      <div class="map" ref={map.ref} style={{ cursor: map.cursor }}>
        <canvas ref={map.canvasRef} aria-hidden="true" />
        <div class="map-layer" style={{ transform: `translate(${view.x.toFixed(1)}px, ${view.y.toFixed(1)}px)` }}>
          <Lines map={map} />
          {map.roads.map(
            ({ id, label, about, tip: note, isShort, isFaint, open }) =>
              label && (
                <button
                  key={id}
                  type="button"
                  class={`float road ${isShort ? 'alert-text' : ''} ${isFaint ? 'faint' : ''}`}
                  onClick={open}
                  aria-label={about}
                  title={note}
                  style={{ left: `${label.x}px`, top: `${label.y}px` }}
                >
                  <ItemIcon at={label.icon} size={22} />
                  {label.text}
                </button>
              ),
          )}
          {map.spots
            .filter((s) => s.isOnMap)
            .map((spot) => (
              <button
                key={spot.number}
                type="button"
                class="spot"
                onClick={spot.pick}
                aria-label={spot.label}
                style={{ left: `${spot.x}px`, top: `${spot.y}px` }}
              >
                {spot.number}
              </button>
            ))}
          {/* In this order the keyboard goes from the factory to its nodes, and then to the other factories. */}
          {mine.map((pin) => (
            <Pin key={pin.id} pin={pin} />
          ))}
          {map.nodes.map((node) => (
            <ResourceNode key={node.index} node={node} map={map} />
          ))}
          {others.map((pin) => (
            <Pin key={pin.id} pin={pin} />
          ))}
          {map.offer?.fromNodes && (
            <i class="new-place" style={{ left: `${map.offer.x}px`, top: `${map.offer.y}px` }} />
          )}
          {map.offer && !map.offer.fromNodes && (
            <button
              type="button"
              class="pin up offer"
              onClick={map.offer.start}
              style={{ left: `${map.offer.x}px`, top: `${map.offer.y}px` }}
            >
              <Icon name="plus" />
              New factory here
            </button>
          )}
          {map.pointers && <Pointers pointers={map.pointers} />}
        </div>
        {tip && (
          <div class={`float tip ${tip.isBelow ? 'under' : ''}`} style={{ left: `${tip.x}px`, top: `${tip.y}px` }}>
            <b>{tip.title}</b>
            <span>{tip.rate}</span>
            {tip.note && <span class="soft">{tip.note}</span>}
          </div>
        )}
      </div>
      <Places map={map} />
      {map.settle && (
        <button type="button" class="here" onClick={map.settle}>
          Place here
        </button>
      )}
      {map.offer?.fromNodes && (
        <button type="button" class="here" onClick={map.offer.start}>
          {map.offer.fromNodes}
        </button>
      )}
      <div class="stage-controls float">
        <button type="button" class="ghost tool" onClick={map.zoomOut} aria-label="Zoom out">
          <Icon name="minus" />
        </button>
        <span class="soft scale">
          <i style={{ width: `${scale.width}px` }} />
          {scale.text}
        </span>
        <button type="button" class="ghost tool" onClick={map.zoomIn} aria-label="Zoom in">
          <Icon name="plus" />
        </button>
        <button type="button" class="ghost tool" onClick={map.showWorld}>
          Whole map
        </button>
        {map.showHome && (
          <button type="button" class="ghost tool" onClick={map.showHome}>
            Factory
          </button>
        )}
        <button type="button" class="ghost tool" onClick={map.allOres.toggle} aria-pressed={map.allOres.isOn}>
          All ores
        </button>
      </div>
    </div>
  );
}

function Lines({ map }: { map: MapView }) {
  return (
    <svg class="map-lines" width="1" height="1" fill="none" stroke-linecap="round" aria-hidden="true">
      {map.roads.map((road) => (
        <g
          key={road.id}
          class={`road-line ${road.isShort ? 'is-short' : ''} ${road.isFaint ? 'faint' : ''}`}
          onClick={road.open}
        >
          <title>{road.tip}</title>
          <path d={road.path} stroke="transparent" stroke-width="18" />
          <path d={road.path} stroke="var(--panel)" stroke-width="6" />
          <path d={road.path} stroke="currentColor" stroke-width="2.5" />
          <path d={road.arrow} fill="currentColor" stroke="var(--panel)" stroke-width="1.5" />
        </g>
      ))}
      {map.lines.map((line, i) => (
        <path
          key={i}
          d={line.path}
          stroke={line.color}
          stroke-width={line.stroke}
          stroke-dasharray={line.isUnneeded ? '2 8' : undefined}
          style={{ opacity: line.opacity }}
        />
      ))}
    </svg>
  );
}

function Pin({ pin }: { pin: Item<MapView['pins']> }) {
  const classes = [
    'pin',
    pin.isDot ? 'dot' : pin.side,
    pin.isBare && !pin.isDot && 'bare',
    pin.isMine && 'mine',
    pin.isFaint && 'faint',
    pin.isTrial && 'trial',
    pin.isUnfinished && !pin.isTrial && 'planned',
  ];
  return (
    <button
      type="button"
      class={classes.filter(Boolean).join(' ')}
      data-pin={pin.isMine ? 'mine' : 'other'}
      onClick={pin.open}
      onKeyDown={pin.isMine ? onArrowKey(pin.nudge) : undefined}
      onFocus={pin.reveal}
      aria-label={pin.label}
      style={{ left: `${pin.x}px`, top: `${pin.y}px` }}
    >
      {pin.isMine && (
        <span class="grip" title="Drag to move">
          <Icon name="grip" />
        </span>
      )}
      {!pin.isDot && pin.icons.map((icon) => <ItemIcon key={icon} at={icon} size={30} />)}
      <span class="clip">{pin.name}</span>
      <Faces faces={pin.visitors} />
    </button>
  );
}

function ResourceNode({ node, map }: { node: Item<MapView['nodes']>; map: MapView }) {
  return (
    <button
      type="button"
      class={`node ${node.hasPicture ? '' : 'far'} ${node.isUsed ? 'used' : ''} ${node.isUnneeded ? 'unneeded' : ''}`}
      // While a place is tried out, a drag that starts on a node under the factory's name moves the factory.
      data-over={node.isCovered ? 'mine' : ''}
      onClick={() => map.selectNode(node.index)}
      onMouseEnter={() => map.showTip(node.index)}
      onMouseLeave={map.hideTip}
      onFocus={(e) => {
        map.reveal(e, node);
        map.showTip(node.index);
      }}
      onBlur={map.hideTip}
      tabIndex={node.isTabStop ? 0 : -1}
      aria-pressed={node.isOn}
      aria-label={node.label}
      style={{
        left: `${node.x.toFixed(1)}px`,
        top: `${node.y.toFixed(1)}px`,
        opacity: node.opacity,
        zIndex: node.isCovered ? 7 : node.layer,
        '--c': node.color,
      }}
    >
      {node.hasPicture ? (
        <>
          <span class="disc">
            <ItemIcon at={node.icon} size={26} />
          </span>
          <span class="pips">
            {Array.from({ length: node.purity + 1 }, (_, i) => (
              <i key={i} />
            ))}
          </span>
        </>
      ) : (
        <span class="speck" style={{ width: `${node.dotSize}px`, height: `${node.dotSize}px` }} />
      )}
    </button>
  );
}
