/** The board is 10 by 10: rows A to J, columns 1 to 10. A cell is row * 10 + column (0 to 99). */
export const SIZE = 10;
export const CELLS = SIZE * SIZE;

export type ModeId = 'classic' | 'salvo' | 'hidden';
export type BotLevel = 0 | 1 | 2 | 3;
export type ShipKind = 'carrier' | 'battleship' | 'cruiser' | 'sub' | 'destroyer';
export type Dir = 'h' | 'v';

export interface ShipDef { kind: ShipKind; name: string; len: number }

/** The standard fleet, in this order everywhere (fleet[i] is always FLEET[i]). */
export const FLEET: readonly ShipDef[] = [
  { kind: 'carrier', name: 'Carrier', len: 5 },
  { kind: 'battleship', name: 'Battleship', len: 4 },
  { kind: 'cruiser', name: 'Cruiser', len: 3 },
  { kind: 'sub', name: 'Submarine', len: 3 },
  { kind: 'destroyer', name: 'Destroyer', len: 2 },
];

/** A placed ship: its stern square (x = column 0–9, y = row 0–9) and direction (across or down). */
export interface Ship { x: number; y: number; dir: Dir }

export const coord = (c: number) => 'ABCDEFGHIJ'[Math.floor(c / SIZE)] + (c % SIZE + 1);
