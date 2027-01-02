import type { Dialog as DialogPrimitive } from '@base-ui/react/dialog';

/** One dialog's place in the stack, and the dialog whose content renders it. */
export type DialogLayer = { readonly parent: DialogLayer | null };

/** Open dialogs, oldest first. */
const openLayers: DialogLayer[] = [];

/** Escape presses that already closed a dialog. */
const spent = new WeakSet<Event>();

export function openLayer(layer: DialogLayer) {
  openLayers.push(layer);

  return () => {
    openLayers.splice(openLayers.indexOf(layer), 1);
  };
}

function rendersInside(layer: DialogLayer, ancestor: DialogLayer): boolean {
  return (
    layer.parent !== null && (layer.parent === ancestor || rendersInside(layer.parent, ancestor))
  );
}

/** Parents that open together with a nested dialog register after it, but never cover it. */
function isCovered(layer: DialogLayer) {
  const index = openLayers.indexOf(layer);

  return index >= 0 && openLayers.slice(index + 1).some((above) => !rendersInside(layer, above));
}

/**
 * Base UI only ranks dialogs nested in each other's content. One rendered elsewhere, such as
 * the settings the app shell opens over a form, takes focus a moment after it appears, and
 * until then Escape would close the covered dialog instead. Returns whether to ignore the close.
 */
export function leavesEscapeToTopDialog(
  layer: DialogLayer,
  details: DialogPrimitive.Root.ChangeEventDetails
) {
  if (details.reason !== 'escape-key') return false;

  if (isCovered(layer) || spent.has(details.event)) {
    details.cancel();
    details.allowPropagation();

    return true;
  }

  spent.add(details.event);

  return false;
}
