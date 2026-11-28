import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import UploadedPhoto from '../../ui/UploadedPhoto';
import { exceedsUploadLimit, MAX_IMAGE_BYTES } from '../../../utils/uploadLimits';
import Card from '../../ui/Card';
import FileDropzone from '../../import/FileDropzone';

interface ImagePickerProps {
  /** The stored image, shown until another file is picked. */
  imagePath: string | null;
  onChange: (file: File) => void;
}

/** The extensions of IMAGE_MIME_TYPES in backend/src/services/cocktail/cocktailImage.ts. */
const IMAGE_EXTENSIONS = '.jpg,.jpeg,.png,.webp';

// 4:3, the shape of a photo on the cocktail cards.
const PHOTO_CLASSES = 'w-32 aspect-[4/3] shrink-0 object-cover rounded-control';

export default function ImagePicker({ imagePath, onChange }: ImagePickerProps) {
  const { t } = useTranslation();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>();
  const [error, setError] = useState<string | null>(null);

  // A preview URL keeps its file in memory until revoked: the cleanup frees the
  // previous one when another file is picked, and the last one on unmount.
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  // A refused file leaves the photo picked before in use, and its name on the button.
  const handleFile = (file: File) => {
    if (exceedsUploadLimit(file, MAX_IMAGE_BYTES)) {
      setError(t('common.requestTooLarge'));
      return;
    }
    setError(null);
    setFileName(file.name);
    setPreviewUrl(URL.createObjectURL(file));
    onChange(file);
  };

  return (
    <Card>
      <h2 className="text-sm text-fg-muted font-medium mb-2">{t('cocktails.image')}</h2>
      <div className="flex items-center gap-4">
        {previewUrl ? (
          <img src={previewUrl} alt="" className={PHOTO_CLASSES} />
        ) : (
          imagePath && (
            <UploadedPhoto imagePath={imagePath} sizes="8rem" alt="" className={PHOTO_CLASSES} />
          )
        )}
        <div className="flex-1 min-w-0">
          <FileDropzone
            accept={IMAGE_EXTENSIONS}
            onFile={handleFile}
            onReject={() => setError(t('cocktails.imageTypeRejected'))}
            label={t('cocktails.chooseImage')}
            fileName={fileName}
          />
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </Card>
  );
}
