export interface Room {
  id: string;
  name: string;
  seats: number;
  /** Opening hours in UTC: a booking fits between these. */
  opens: number;
  closes: number;
  centsPerHour: number;
}

export interface Member {
  id: string;
  name: string;
  email: string;
  admin: boolean;
}

export interface Booking {
  id: string;
  roomId: string;
  memberId: string;
  start: string;
  end: string;
  createdAt: string;
}

export type Clock = () => Date;
