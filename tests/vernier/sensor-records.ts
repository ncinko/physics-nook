/** Sensor memory records as read from real sensors by Graphical Analysis. */

const bytes = (hex: string): Uint8Array =>
  Uint8Array.from(hex.split(' ').map((byte) => Number.parseInt(byte, 16)));

export const FORCE_PLATE_RECORD = bytes(
  '01 33 b9 00 00 13 20 02 46 4f 52 43 45 20 50 4c 41 54 45 20 33 35 30 30 00 00 00 00 46 4f 52 43 45 00 00 00 00 00 00 00 00 22 06 01 6f 12 03 3b 0a d7 a3 3c b4 00 02 00 01 0e 01 00 00 7a c4 00 00 7a 45 05 01 00 00 00 7a c4 00 00 7a 44 00 00 00 00 28 4e 29 00 00 00 00 5c cf 60 c3 5c cf 60 43 00 00 00 00 28 4c 42 29 00 00 00 00 00 00 00 00 00 80 3f 00 00 00 00 28 56 29 00 00 00 00 47',
);

export const MAGNET_RECORD = bytes(
  '01 2d 22 01 00 13 25 01 4c 4f 20 4d 41 47 4e 45 54 20 46 4c 44 00 00 00 00 00 00 00 4d 41 47 4e 45 54 20 46 00 00 00 00 00 45 07 01 6f 12 83 3a cd cc 4c 3d b4 00 00 00 01 0e 01 00 00 20 c1 00 00 a0 40 0f 01 00 4c 1a fc c0 66 66 4e 40 00 00 00 00 28 4d 54 29 00 00 00 70 90 9d c2 00 00 01 42 00 00 00 00 28 47 29 00 00 00 00 00 00 00 00 00 00 80 3f 00 00 00 00 28 56 29 00 00 00 00 7f',
);

/** The whole reply carrying the Force Plate record, as one packet. */
export const FORCE_PLATE_REPLY = bytes(
  '98 86 05 76 27 fa 01 33 b9 00 00 13 20 02 46 4f 52 43 45 20 50 4c 41 54 45 20 33 35 30 30 00 00 00 00 46 4f 52 43 45 00 00 00 00 00 00 00 00 22 06 01 6f 12 03 3b 0a d7 a3 3c b4 00 02 00 01 0e 01 00 00 7a c4 00 00 7a 45 05 01 00 00 00 7a c4 00 00 7a 44 00 00 00 00 28 4e 29 00 00 00 00 5c cf 60 c3 5c cf 60 43 00 00 00 00 28 4c 42 29 00 00 00 00 00 00 00 00 00 80 3f 00 00 00 00 28 56 29 00 00 00 00 47',
);
