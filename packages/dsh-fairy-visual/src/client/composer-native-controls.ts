import clientModule0 from './composer-marker-projection';
const { markControls } = clientModule0;

// Native placement is marker-only: CSS places the official nodes in the dock.
function placeNativeControlMarkers(card) {
  return markControls(card);
}

export default { placeNativeControlMarkers };
