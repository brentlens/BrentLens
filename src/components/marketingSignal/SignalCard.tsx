export type BadgeVariant = 'danger' | 'warning' | 'success';

export type SignalCardProps = {
  label: string;
  badge: string;
  badgeType: BadgeVariant;
  headline: string;
  description: string;
  alert: string;
  alertType: BadgeVariant;
};

const BADGE_STYLES: Record<BadgeVariant, string> = {
  danger: 'border-[#ffb9c3] bg-[#fff0f2] text-[#ff3655]',
  warning: 'border-[#ffdaa0] bg-[#fff7e9] text-[#ff9900]',
  success: 'border-[#a7f3d0] bg-[#ecfdf5] text-[#059669]',
};

const ALERT_STYLES: Record<BadgeVariant, string> = {
  danger: 'border-[#ffb9c3] bg-[#ffeaed] text-[#ff3655]',
  warning: 'border-[#ffdaa0] bg-[#fff5e4] text-[#e98b00]',
  success: 'border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]',
};

export function SignalCard({
  label,
  badge,
  badgeType,
  headline,
  description,
  alert,
  alertType,
}: SignalCardProps) {
  return (
    <section className="rounded-[14px] border border-[#e5e7eb] bg-white p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <span className="text-[12px] font-bold uppercase tracking-[0.7px] text-[#64748b]">
          {label}
        </span>

        <span
          className={`whitespace-nowrap rounded-full border px-2 py-[3px] text-[11px] font-bold uppercase leading-none ${BADGE_STYLES[badgeType]}`}
        >
          {badge}
        </span>
      </div>

      <h2 className="mb-3 text-[18px] font-bold leading-[1.5] tracking-[-0.25px] text-[#101827]">
        {headline}
      </h2>

      <div className="mb-3 border-t border-[#e9ebef]" />

      <p className="mb-4 text-[16px] leading-[1.65] text-[#334e70]">
        {description}
      </p>

      <div
        className={`whitespace-pre-line rounded-[10px] border px-[14px] py-[11px] text-[14px] font-medium leading-[1.6] ${ALERT_STYLES[alertType]}`}
      >
        {alert}
      </div>
    </section>
  );
}