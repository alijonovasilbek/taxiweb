/** Ijrochi balansi (GET /balance): joriy summa, harakatlar, cheklar, xizmat haqlari va buyurtma olishga to'sqinliklar */
import { useQuery } from '@tanstack/react-query';

import { api } from '../api/client';

export type Tx = { id: number; amount: number; kind: string; note: string | null; created_at: string | null; balance_after: number | null };
export type Topup = { id: number; amount: number | null; approved_amount: number | null; status: string; reject_reason: string | null; created_at: string | null; source: string };
export type BalanceInfo = {
  balance: number; transactions: Tx[]; topups: Topup[]; fees: { code: string; name: string; amount: number }[];
  blockers: string[]; bot_url: string; card_number: string; card_owner: string; note: string;
  /** per_order — har buyurtma uchun xizmat haqi; package — muddatli paket faol (taksi uchun haq yechilmaydi) */
  mode: 'per_order' | 'package';
  package: { id: number; days: number; starts_at: string | null; ends_at: string | null } | null;
  plans: Plan[];
};
export type Plan = { id: number; days: number; price: number; per_day: number };

export const balanceKey = ['balance'];
export const useBalance = () => useQuery({ queryKey: balanceKey, queryFn: () => api<BalanceInfo>('/balance'), staleTime: 15_000 });

