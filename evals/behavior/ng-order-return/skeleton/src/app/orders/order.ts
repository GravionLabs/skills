export interface Order {
  id: number;
  customer: { name: string; gold: boolean };
  totalInCents: number;
  deliveredAt: string | null;
  returnedAt: string | null;
}
