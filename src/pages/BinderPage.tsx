import { PageHeader } from '@/components/PageHeader';
import { PageTips } from '@/features/guide';
import { Binder } from '@/features/binder';
import { getLanguage, tr } from '@/lib/i18n';

/**
 * The rider's own compartment of the Binder (licence, breakdown cover, ID…),
 * reached from Settings → Safety and from the calendar's reminders about them.
 * A vehicle's documents are in the Garage, in its Binder tab.
 */
export default function BinderPage() {
  return (
    <div className="min-h-dvh px-4 pt-4 pb-10 safe-top safe-bottom md:px-5">
      <PageTips
        page="binder"
        tips={[{ target: '[data-tip="binder"]', text: tr("Your documents stay locked here with your alarm pattern. Their dates go on your calendar with reminders.") }]}
      />
      <PageHeader title={tr("Binder")} subtitle={tr("Your licence, cover and ID")} backTo="/settings" />
      <div data-tip="binder" className="max-w-xl mx-auto">
        <Binder lang={getLanguage()} />
      </div>
    </div>
  );
}
