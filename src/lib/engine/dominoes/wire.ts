/**
 * A board on its way to a browser. Written out in full, a long line and a big hand would take a table past the
 * 4 KB a live update may be. So the line and the open places go as short lists, what can be worked out from
 * them is left off, and the browser puts it all back together.
 */
import { half, placesFor } from './line';
import type { DominoBoard, Place, Placed, Tile } from './types';

/** Tile, on, exit, seat, points: a Placed without its `entry`, which follows from the rest. */
export type PackedTile = [tile: Tile, on: number, exit: number, seat: number, points: number];
/** `legal` isn't sent: it's your tiles against the open places. */
export type DominoWire = Omit<DominoBoard, 'line' | 'open' | 'legal'> & { line: PackedTile[]; open: [on: number, exit: number][] };

export function packBoard({ legal: _, line, open, ...rest }: DominoBoard): DominoWire {
  return { ...rest, line: line.map((p) => [p.tile, p.on, p.exit, p.seat, p.points]), open: open.map((p) => [p.on, p.exit]) };
}

export function unpackBoard(wire: DominoWire): DominoBoard {
  // The number showing at a way out. A double's four all show the same one.
  const pipAt = (on: number, exit: number) => half(wire.line[on][0], exit & 1);
  const line = wire.line.map(([tile, on, exit, seat, points]): Placed => {
    // As withTile in line.ts: it went in by the half that matches the way out it was played on.
    const entry = on < 0 ? -1 : half(tile, 0) === pipAt(on, exit) ? 0 : 1;
    return { tile, seat, on, exit, entry, points };
  });
  const open = wire.open.map(([on, exit]): Place => ({ on, exit, pip: pipAt(on, exit) }));
  const legal = wire.turn === wire.seat ? wire.myHand.map((tile) => ({ tile, places: placesFor(tile, line, open) })).filter((l) => l.places.length) : [];
  return { ...wire, line, open, legal };
}
