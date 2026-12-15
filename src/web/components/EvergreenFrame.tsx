/**
 * Christmas evergreen garland frame around the board.
 * Pre-baked transparent WebP image (`frame-evergreen.webp`, including its soft shadow) so every board
 * shares a single static GPU texture instead of 200+ live SVG nodes and CSS `filter: drop-shadow`.
 */
import { memo } from 'react';

export const EvergreenFrame = memo(function EvergreenFrame() {
  return (
    <img
      className="evergreen-garland"
      src="/themes/board/frame-evergreen.webp"
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
    />
  );
});
