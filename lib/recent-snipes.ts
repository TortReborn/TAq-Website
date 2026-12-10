export interface RecentSnipe {
  territory: string;
  attacker: string;
  defender: string;
  attackerPrefix?: string;
  defenderPrefix?: string;
  capturedAt: string;
  connectionsHeld: number;
  connectionsTotal: number;
}
