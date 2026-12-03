import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ClipboardList } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/PageHeader';
import { PixelLoader } from '@/components/PixelLoader';
import { Button } from '@/components/ui/button';
import { tr } from '@/lib/i18n';
import { demoBlocked } from '@/lib/demoGuard';
import { useProfile } from '@/features/profile';
import { useViewings } from '@/features/viewing';
import { PageTips } from '@/features/guide';
import { SalePackView } from '@/features/salepack/components/SalePackView';
import { loadPublicPack } from '@/features/salepack/lib/salePacks';
import { viewingFromSale } from '@/features/salepack/lib/toViewing';
import type { PublicSalePack } from '@/features/salepack/lib/pack';

/**
 * blacktoplive.com/sale/<id>: a seller's sale pack, for anyone with the link,
 * no app or account. A buyer who rides with Blacktop can take it into their
 * Garage as a viewing.
 */
export default function SalePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { hasProfile } = useProfile();
  const viewings = useViewings();
  const [pack, setPack] = useState<PublicSalePack | null | 'down' | undefined>(undefined);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let live = true;
    void loadPublicPack(id).then((p) => live && setPack(p));
    return () => {
      live = false;
    };
  }, [id]);

  const viewing = viewings.find((v) => v.sale === id);
  const toViewing = async () => {
    if (viewing) {
      navigate(`/garage?viewing=${viewing.id}`);
      return;
    }
    if (pack == null || pack === 'down' || demoBlocked()) return;
    setAdding(true);
    const v = await viewingFromSale(id, pack);
    setAdding(false);
    if (v === 'full') {
      toast.error(tr("Your Garage holds six viewings. Remove one to add this."));
      return;
    }
    toast.success(tr("Added to your viewings"));
    navigate(`/garage?viewing=${v.id}`);
  };

  return (
    <div className="min-h-dvh safe-top safe-bottom">
      <div className="px-4 max-w-xl mx-auto">
        <PageHeader sticky title={tr("For sale")} onBack={() => navigate('/')} backLabel={hasProfile ? tr("Go back") : tr("Blacktop")} />
      </div>
      <main className="px-4 pt-2">
        {pack === undefined ? (
          <div className="flex justify-center py-20 text-accent">
            <PixelLoader className="w-6 h-6" />
          </div>
        ) : pack === null || pack === 'down' ? (
          <div className="mx-auto max-w-sm py-16 text-center space-y-2">
            <p className="text-lg font-bold">{pack === 'down' ? tr("Couldn't load this page") : tr("This page has gone")}</p>
            <p className="text-sm text-muted-foreground">
              {pack === 'down' ? tr("Check your connection and try again.") : tr("The seller took it down, or it ran out. Sale packs last 90 days.")}
            </p>
          </div>
        ) : (
          <>
            {hasProfile && (
              <div className="mx-auto max-w-xl mb-4">
                <Button data-tip="sale-viewing" className="w-full" disabled={adding} onClick={() => void toViewing()}>
                  {adding ? <PixelLoader className="w-4 h-4" /> : <ClipboardList className="w-4 h-4" />}
                  {viewing ? tr("Open my viewing notes") : tr("Add to my viewings")}
                </Button>
                <PageTips
                  page="sale"
                  tips={[{ target: '[data-tip="sale-viewing"]', text: tr("Going to see it? This starts viewing notes in your Garage with the seller's photos, price and plate already on them.") }]}
                />
              </div>
            )}
            <SalePackView id={id} pack={pack} />
          </>
        )}
      </main>
    </div>
  );
}
