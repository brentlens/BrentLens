/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from 'next/server';
import DodoPayments from 'dodopayments';
import { SERVER_PLANS } from '@/configs/plans';
import { syncSubscriptionRecord } from '@/lib/subscriptionSync';

const dodo = new DodoPayments({
  bearerToken: process.env.DODO_PAYMENTS_API_KEY!,
  environment:
    (process.env.DODO_PAYMENTS_ENVIRONMENT as 'test_mode' | 'live_mode') ||
    'test_mode',
});

export async function POST(req: Request) {
  try {
    const { paymentId, subscriptionId, userId } = await req.json();

    let transaction: any = null;
    let isSuccess = false;

    // 1. Validate status directly from Dodo API
    if (subscriptionId) {
      transaction = await dodo.subscriptions.retrieve(subscriptionId);
      isSuccess =
        transaction.status === 'active' || transaction.status === 'on_hold';
    } else if (paymentId) {
      transaction = await dodo.payments.retrieve(paymentId);
      isSuccess = transaction.status === 'succeeded';
    } else {
      return NextResponse.json(
        { success: false, error: 'No transaction ID provided' },
        { status: 400 }
      );
    }

    if (!isSuccess || !transaction) {
      return NextResponse.json({
        success: false,
        status: transaction?.status || 'failed',
        error: 'Transaction was not successful or is still pending.',
      });
    }

    // 2. Read tamper-proof metadata locked during checkout creation
    const metadata = transaction.metadata || {};
    const planKey = metadata.plan_key || 'pro';
    const plan = SERVER_PLANS[planKey];

    const resolvedEmail =
      metadata.user_email || transaction.customer?.email || '';
    const resolvedName =
      metadata.user_name || transaction.customer?.name || '';
    const resolvedAmount = plan
      ? plan.amount
      : Number(metadata.plan_amount || 0);
    const providerCustomerId =
      transaction.customer?.customer_id || transaction.customer_id || null;
    const providerSubscriptionId =
      subscriptionId || transaction.subscription_id || null;
    const isTrial =
      Boolean(transaction.trial_period_days) ||
      transaction.status === 'trialing';

    // 3. Record the verified payment/subscription in `subscriptions` & sync `users_profile`
    const { subscription, userId: syncedUserId } = await syncSubscriptionRecord({
      userId: userId || metadata.user_id || metadata.userId || null,
      email: resolvedEmail,
      name: resolvedName,
      planKey,
      planId: null,
      amount: resolvedAmount,
      status: transaction.status === 'succeeded' ? 'active' : transaction.status,
      isOnTrial: isTrial,
      paymentProvider: 'dodo',
      providerCustomerId,
      providerSubscriptionId,
      expiresAt:
        transaction.expires_at || transaction.next_billing_date || null,
    });

    return NextResponse.json({
      success: true,
      status: transaction.status,
      subscription,
      verifiedData: {
        userId: syncedUserId,
        email: resolvedEmail,
        name: resolvedName,
        planKey,
        planLabel: plan ? plan.label : metadata.plan_label,
        planAmount: resolvedAmount,
        industry: metadata.industry || '',
        country: metadata.country || '',
        subscriptionId: providerSubscriptionId,
        paymentId: paymentId || null,
        providerCustomerId,
      },
    });
  } catch (error: any) {
    console.error('Payment Verification Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Verification check failed' },
      { status: 500 }
    );
  }
}