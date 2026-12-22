// S1 (22 Dec 2026) - sub-heading that splits a settings page into its
// "Public profile" part (what others see) and its private "Payments" part
// (UPI, Razorpay). `section` lands on data-afa-settings-section for e2e.
// Design tokens only.
export default function SettingsSectionHeading({ section, children }: { section: 'public-profile' | 'payments'; children: React.ReactNode }) {
  return (
    <h2
      data-afa-settings-section={section}
      style={{
        fontFamily: 'var(--font-ui)',
        fontSize: 'var(--afa-text-subtitle)',
        fontWeight: 600,
        color: 'var(--afa-text-primary)',
        margin: 'var(--afa-space-6) 0 var(--afa-space-3)',
      }}
    >
      {children}
    </h2>
  )
}
