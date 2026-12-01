import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X, Image as ImageIcon, Play, MapPin, MapPinOff, Trash2 } from 'lucide-react';
import type { GpsPoint, RidePhoto, RideRecording } from '@/types/blacktop';
import { toast } from 'sonner';
import { imageKind } from '@/lib/fileKind';
import { tr } from '@/lib/i18n';
import { formatDuration } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { PixelLoader } from '@/components/PixelLoader';
import { photoFacts, placeOnRide } from '../lib/photoTime';
import { deletePhotos, savePhoto, shrinkPhoto, usePhotoUrls } from '../lib/ridePhotoStore';

interface RidePhotosProps {
  rideId: string;
  photos: RidePhoto[];
  /** The ride's track, to put each photo where it was taken. */
  points: GpsPoint[];
  onAddPhoto: (photo: RidePhoto) => void;
  onUpdatePhoto: (photoId: string, patch: Partial<RidePhoto>) => void;
  onRemovePhoto: (photoId: string) => void;
  recording?: RideRecording;
  onRemoveRecording?: () => void;
}

const MAX_PHOTOS = 24;

/**
 * A ride's photos: picked several at once, kept on the phone (ridePhotoStore) and put on the ride by when
 * (or where) they were taken, so the flyover shows each one as it gets there. One that belongs to another
 * time can be put anywhere by hand: opened, its slider says where on the ride it goes.
 */
export function RidePhotos({ rideId, photos, points, onAddPhoto, onUpdatePhoto, onRemovePhoto, recording, onRemoveRecording }: RidePhotosProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<RideRecording | null>(null);
  const [busy, setBusy] = useState(false);
  const urls = usePhotoUrls(photos);
  const open = photos.find((p) => p.id === openId) ?? null;

  // Only show video if it's been saved (exported to phone)
  const showVideo = recording?.savedAt && recording?.thumbnailUrl;

  const track = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  const start = track[0]?.timestamp ?? 0;
  const end = track[track.length - 1]?.timestamp ?? 0;
  const canPlace = track.length > 1;

  const handleFiles = async (files: File[]) => {
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) toast.error(tr("Maximum {0} photos per ride", [MAX_PHOTOS]));
    setBusy(true);
    let added = 0;
    let placed = 0;
    for (const file of files.slice(0, room)) {
      // Android's picker often gives a photo no type: go by what's in the file.
      if (!file.type.startsWith('image/') && !(await imageKind(file))) {
        toast.error(tr("Please select an image file"));
        continue;
      }
      try {
        const at = canPlace ? placeOnRide(await photoFacts(file), track) : null;
        const id = crypto.randomUUID();
        await savePhoto(id, rideId, await shrinkPhoto(file));
        onAddPhoto({ id, addedAt: new Date().toISOString(), ...(at != null ? { at } : {}) });
        added++;
        if (at != null) placed++;
      } catch (err) {
        toast.error(tr("Failed to add photo"));
        console.error('Photo error:', err);
      }
    }
    setBusy(false);
    if (!added) return;
    toast.success(added === 1 ? tr("Photo added") : tr("{0} photos added", [added]), {
      description: !canPlace
        ? undefined
        : placed === added
          ? tr("The flyover shows them where they were taken.")
          : tr("Some weren't taken on this ride: open one to choose where the flyover shows it."),
    });
  };

  const remove = (id: string) => {
    onRemovePhoto(id);
    void deletePhotos([id]);
    setOpenId(null);
    toast.success(tr("Photo removed"));
  };

  return (
    <div className="space-y-3" data-tip="ride-photos">
      <div className="flex items-center gap-2 text-muted-foreground">
        <ImageIcon className="w-4 h-4" />
        <span className="text-xs uppercase tracking-wide">{tr("Photos (")}{photos.length}/{MAX_PHOTOS})</span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {/* Video thumbnail - first in gallery if saved */}
        {showVideo && (
          <button type="button" onClick={() => setSelectedVideo(recording)} className="relative aspect-square rounded-lg overflow-hidden bg-muted">
            <img src={recording.thumbnailUrl} alt={tr("Ride video")} className="w-full h-full object-cover" />
            <span className="absolute inset-0 flex items-center justify-center bg-black/30">
              <span className="w-8 h-8 rounded-lg bg-white/90 flex items-center justify-center">
                <Play className="w-4 h-4 text-black fill-black ml-0.5" />
              </span>
            </span>
            <span className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/70 rounded text-[10px] text-white font-medium">{tr("VIDEO")}</span>
          </button>
        )}

        {photos.map((photo) => (
          <button key={photo.id} type="button" onClick={() => setOpenId(photo.id)} aria-label={tr("Ride photo")} className="relative aspect-square rounded-lg overflow-hidden bg-muted">
            {urls[photo.id] && <img src={urls[photo.id]} alt="" className="w-full h-full object-cover" />}
            {canPlace && (
              <span className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/70 rounded text-[10px] text-white font-mono inline-flex items-center gap-1">
                {photo.at != null ? (
                  <>
                    <MapPin className="w-3 h-3" /> {formatDuration(Math.round((photo.at - start) / 1000))}
                  </>
                ) : (
                  <MapPinOff className="w-3 h-3" />
                )}
              </span>
            )}
          </button>
        ))}

        {photos.length < MAX_PHOTOS && (
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="aspect-square rounded-lg border-2 border-dashed border-border hover:border-accent hover:bg-accent/5 transition-colors flex flex-col items-center justify-center gap-1"
          >
            {busy ? <PixelLoader className="w-5 h-5 text-muted-foreground" /> : <Plus className="w-5 h-5 text-muted-foreground" />}
            <span className="text-[10px] text-muted-foreground">{tr("Add")}</span>
          </button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) void handleFiles(files);
        }}
        className="hidden"
      />

      {/* Fullscreen photo, with where on the ride it goes */}
      {open && createPortal(
        <div role="dialog" aria-label={tr("Ride photo")} className="fixed inset-0 z-[90] safe-frame bg-background/95 flex flex-col items-center p-4 gap-3 animate-fade-in" onClick={() => setOpenId(null)}>
          <button onClick={() => setOpenId(null)} aria-label={tr("Close")} className="glove-hit self-end p-2 bg-card rounded-xl hover:bg-muted transition-colors shrink-0">
            <X className="w-5 h-5" />
          </button>
          <div className="flex-1 min-h-0 flex items-center">
            {urls[open.id] && <img src={urls[open.id]} alt={tr("Ride photo")} className="max-w-full max-h-full object-contain rounded-lg" onClick={(e) => e.stopPropagation()} />}
          </div>
          <div className="w-full max-w-md shrink-0 rounded-2xl frost p-3 space-y-2" onClick={(e) => e.stopPropagation()}>
            {canPlace && (
              <>
                <p className="text-xs text-muted-foreground">
                  {open.at != null ? tr("On the flyover at {0} into the ride", [formatDuration(Math.round((open.at - start) / 1000))]) : tr("Not on the flyover. Slide to where it was taken.")}
                </p>
                <input
                  type="range"
                  min={start}
                  max={end}
                  step={1000}
                  value={open.at ?? start}
                  onChange={(e) => onUpdatePhoto(open.id, { at: Number(e.target.value) })}
                  aria-label={tr("Where on the ride")}
                  className="w-full accent-[hsl(var(--accent))] h-6"
                />
              </>
            )}
            <Button variant="outline" className="w-full h-11 rounded-xl gap-2" onClick={() => remove(open.id)}>
              <Trash2 className="w-4 h-4" /> {tr("Remove photo")}
            </Button>
          </div>
        </div>,
        document.body,
      )}

      {/* Fullscreen Video View */}
      {selectedVideo && createPortal(
        <div onClick={() => setSelectedVideo(null)} className="fixed inset-0 z-[90] safe-frame bg-background/95 flex flex-col items-center justify-center gap-3 p-4 animate-fade-in">
          <button onClick={() => setSelectedVideo(null)} aria-label={tr("Close")} className="glove-hit absolute top-4 right-4 p-2 bg-card rounded-xl hover:bg-muted transition-colors z-10">
            <X className="w-5 h-5" />
          </button>
          <img src={selectedVideo.thumbnailUrl} alt={tr("Video thumbnail")} className="max-w-full max-h-[70vh] object-contain rounded-lg" onClick={(e) => e.stopPropagation()} />
          <p className="text-white/80 text-sm">{tr("Video saved to device")}</p>
          {onRemoveRecording && (
            <Button
              variant="outline"
              className="h-11 rounded-xl gap-2"
              onClick={(e) => {
                e.stopPropagation();
                onRemoveRecording();
                setSelectedVideo(null);
                toast.success(tr("Video removed from gallery"));
              }}
            >
              <Trash2 className="w-4 h-4" /> {tr("Remove")}
            </Button>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
