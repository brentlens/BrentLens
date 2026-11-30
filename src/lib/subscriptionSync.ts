/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export interface SyncSubscriptionInput {
  userId?: string | null;
  email?: string | null;
  name?: string | null;
  planKey: string;
  planId?: string | null;
  amount?: number | null;
  currency?: string;
  status: string; // e.g. 'active' | 'pending' | 'cancelled' | 'expired'
  isOnTrial?: boolean;
  paymentProvider?: string; // e.g. 'dodo'
  providerCustomerId?: string | null;
  providerSubscriptionId?: string | null;
  expiresAt?: string | null;
  activatedAt?: string | null;
}

export async function syncSubscriptionRecord(input: SyncSubscriptionInput) {
  const nowIso = new Date().toISOString();
  const normalizedEmail = input.email ? input.email.trim().toLowerCase() : null;
  const provider = input.paymentProvider || 'dodo';

  let resolvedUserId = input.userId || null;

  if (!resolvedUserId && normalizedEmail) {
    const { data: profileByEmail } = await supabase
      .from('users_profile')
      .select('id')
      .ilike('email', normalizedEmail)
      .maybeSingle();
    resolvedUserId = profileByEmail?.id ?? null;
  }

  const isActive = input.status === 'active' || input.status === 'trialing';
  const effectiveActivatedAt =
    input.activatedAt ?? (isActive ? nowIso : null);

  const effectiveExpiresAt =
    input.expiresAt ??
    (input.isOnTrial
      ? new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()
      : null);

  let existingSub: any = null;

  if (input.providerSubscriptionId) {
    const { data } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('payment_provider', provider)
      .eq('provider_subscription_id', input.providerSubscriptionId)
      .maybeSingle();
    existingSub = data;
  }

  if (!existingSub && resolvedUserId) {
    const { data } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('user_id', resolvedUserId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    existingSub = data;
  }

  if (!existingSub && normalizedEmail) {
    const { data } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('customer_email', normalizedEmail)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    existingSub = data;
  }

  const payload: Record<string, any> = {
    user_id: resolvedUserId ?? existingSub?.user_id ?? null,
    plan_id: input.planId ?? existingSub?.plan_id ?? null,
    plan_key: input.planKey,
    amount: input.amount ?? existingSub?.amount ?? null,
    currency: input.currency ?? existingSub?.currency ?? 'USD',
    customer_email: normalizedEmail ?? existingSub?.customer_email ?? null,
    status: input.status,
    isOnTrial: Boolean(input.isOnTrial),
    payment_provider: provider,
    provider_customer_id:
      input.providerCustomerId ?? existingSub?.provider_customer_id ?? null,
    provider_subscription_id:
      input.providerSubscriptionId ??
      existingSub?.provider_subscription_id ??
      null,
    activated_at: existingSub?.activated_at ?? effectiveActivatedAt,
    expires_at: effectiveExpiresAt ?? existingSub?.expires_at ?? null,
    updated_at: nowIso,
  };

  let savedSub: any = null;
  if (existingSub?.id) {
    const { data, error } = await supabase
      .from('subscriptions')
      .update(payload)
      .eq('id', existingSub.id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    savedSub = data;
  } else {
    const { data, error } = await supabase
      .from('subscriptions')
      .insert(payload)
      .select()
      .single();
    if (error) throw new Error(error.message);
    savedSub = data;
  }

  if (resolvedUserId) {
    const nextRole =
      input.status === 'cancelled' || input.status === 'expired'
        ? 'starter'
        : input.planKey.toLowerCase();

    await supabase
      .from('users_profile')
      .update({
        role: nextRole,
        subscription_status: input.status,
      })
      .eq('id', resolvedUserId);
  }

  return { subscription: savedSub, userId: resolvedUserId };
}