import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type {
  EntityResolutionAction,
  ImportEntityResolution,
  ImportPreviewResponse,
} from '../../types';
import Button from '../ui/Button';
import {
  IMPORT_ENTITY_TYPES,
  existingRowFor,
  referenceLabel,
  resolutionKey,
  type ImportEntityType,
  type ImportResolutions,
} from './importResolutions';
import { entitySelection } from './entitySelection';
import { existingOptionLabel, type ImportReferenceLists } from './useImportReferenceLists';

interface ImportStepConfirmProps {
  preview: ImportPreviewResponse;
  resolutions: ImportResolutions;
  lists: ImportReferenceLists;
  isLoading: boolean;
  onBack: () => void;
  onConfirm: () => void;
}

interface SummaryLine {
  key: string;
  type: string;
  name: string;
  mappedTo?: string;
}

interface Summary {
  created: SummaryLine[];
  mapped: SummaryLine[];
  skipped: SummaryLine[];
}

/** Name of the existing entity the admin picked, which may differ from the backend's match. */
function mappedName(
  type: ImportEntityType,
  entity: ImportEntityResolution,
  resolution: EntityResolutionAction,
  lists: ImportReferenceLists,
): string {
  const { existingId } = resolution;
  const options =
    type === 'bottles'
      ? entitySelection(
          entity,
          type,
          lists.bottles,
          resolution,
          lists.bottleRead === 'sincePreview',
          lists.substitutes?.get(resolutionKey(type, entity.ref)),
        ).options
      : lists[type];
  const picked = options.find((option) => option.id === existingId);
  if (picked) return existingOptionLabel(type, picked);
  // The lists may still be loading when the admin chooses one of the preview matches.
  const match =
    entity.existingMatch ?? entity.ambiguousMatches?.find((row) => row.id === existingId);
  if (match && match.id === existingId) return match.name;
  return '?';
}

function buildSummary(
  preview: ImportPreviewResponse,
  resolutions: ImportResolutions,
  lists: ImportReferenceLists,
  t: TFunction,
): Summary {
  const summary: Summary = { created: [], mapped: [], skipped: [] };
  for (const type of IMPORT_ENTITY_TYPES) {
    for (const entity of preview[type]) {
      const key = resolutionKey(type, entity.ref);
      const resolution = resolutions[type][key];
      const line = {
        key: `${type}-${key}`,
        type: t(`cocktails.importWizard.${type}`),
        name: referenceLabel(type, entity.ref, t),
      };
      // A category or unit to create that exists ignoring case: the backend uses that row as it is
      const existing =
        resolution?.action === 'create' && resolution.data
          ? existingRowFor(type, resolution.data, lists)
          : null;
      if (existing?.status === 'found') {
        summary.mapped.push({ ...line, mappedTo: existingOptionLabel(type, existing.row) });
      } else if (resolution?.action === 'create') {
        summary.created.push({
          ...line,
          name:
            type === 'bottles'
              ? referenceLabel(type, { ...entity.ref, ...resolution.data }, t)
              : (resolution.data?.name ?? line.name),
        });
      } else if (resolution?.action === 'skip') {
        summary.skipped.push(line);
      } else if (resolution?.action === 'reuse_created') {
        const source = summary.created.find(
          (item) => item.key === `bottles-${resolution.createdKey}`,
        );
        if (source)
          summary.mapped.push({
            ...line,
            mappedTo: t('cocktails.importWizard.reuseBottle', { name: source.name }),
          });
      } else if (resolution?.action === 'use_existing') {
        summary.mapped.push({
          ...line,
          mappedTo: mappedName(type, entity, resolution, lists),
        });
      }
    }
  }
  return summary;
}

function SummarySection({
  title,
  lines,
  marker,
  className,
}: {
  title: string;
  lines: SummaryLine[];
  marker: string;
  className: string;
}) {
  const { t } = useTranslation();
  if (lines.length === 0) return null;
  return (
    <section>
      <h3 className="text-sm font-semibold mb-2">
        {title} ({lines.length})
      </h3>
      <ul className="space-y-1">
        {lines.map((line) => (
          <li
            key={line.key}
            className={`flex flex-wrap items-center gap-2 wrap-anywhere text-sm rounded-control px-3 py-1.5 border ${className}`}
          >
            <span aria-hidden="true">{marker}</span>
            <span className="text-xs text-fg-muted w-20">{line.type}</span>
            <span>{line.name}</span>
            {line.mappedTo !== undefined && (
              <>
                <span aria-hidden="true">→</span>
                <span className="sr-only">{t('cocktails.importWizard.mapsTo')}</span>
                <span className="text-fg">{line.mappedTo}</span>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function ImportStepConfirm({
  preview,
  resolutions,
  lists,
  isLoading,
  onBack,
  onConfirm,
}: ImportStepConfirmProps) {
  const { t } = useTranslation();
  const summary = buildSummary(preview, resolutions, lists, t);

  return (
    <div className="space-y-6">
      <div className="bg-surface-2 border border-line rounded-card p-5">
        <p className="font-serif text-2xl font-semibold text-fg">{preview.cocktail.name}</p>
        {preview.cocktail.description && (
          <p className="text-sm text-fg-muted mt-1 italic">{preview.cocktail.description}</p>
        )}
      </div>

      <SummarySection
        title={t('cocktails.importWizard.entitiesToCreate')}
        lines={summary.created}
        marker="+"
        className="text-success bg-success/5 border-success/20"
      />
      <SummarySection
        title={t('cocktails.importWizard.entitiesMapped')}
        lines={summary.mapped}
        marker="~"
        className="text-info bg-info/5 border-info/20"
      />
      <SummarySection
        title={t('cocktails.importWizard.skip')}
        lines={summary.skipped}
        marker="-"
        className="text-fg-muted bg-surface-2 border-line"
      />

      <div className="flex justify-between">
        <Button variant="ghost" onClick={onBack} disabled={isLoading}>
          {t('cocktails.importWizard.back')}
        </Button>
        <Button
          onClick={(event) => {
            // A second click on Next can land here. Keyboard activation has detail 0.
            if (event.detail < 2) onConfirm();
          }}
          loading={isLoading}
        >
          {isLoading
            ? t('cocktails.importWizard.importing')
            : t('cocktails.importWizard.confirmImport')}
        </Button>
      </div>
    </div>
  );
}
