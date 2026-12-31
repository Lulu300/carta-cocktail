import { useState, useRef, useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { CocktailExportFormat } from '../../types';
import Button from '../ui/Button';
import FileDropzone from './FileDropzone';
import Alert from '../ui/Alert';

interface ImportStepUploadProps {
  recipes: CocktailExportFormat[];
  /** JSON files of the selected archive that hold no recipe, by their path in it. */
  ignoredFiles?: string[];
  onLoaded: (recipes: CocktailExportFormat[], ignoredFiles: string[]) => void;
  onNext: () => void;
  onReading?: (reading: boolean) => void;
  replaceSelection?: (apply: () => void) => (() => boolean) | undefined;
}

/** The fields the wizard reads before the backend validates the whole recipe. */
function isRecipe(data: unknown): data is CocktailExportFormat {
  if (!data || typeof data !== 'object') return false;
  const { version, cocktail } = data as { version?: unknown; cocktail?: Record<string, unknown> };
  return (
    version === 1 &&
    !!cocktail?.name &&
    Array.isArray(cocktail.ingredients) &&
    Array.isArray(cocktail.instructions)
  );
}

function parseRecipe(text: string): CocktailExportFormat | null {
  try {
    const data: unknown = JSON.parse(text);
    return isRecipe(data) ? data : null;
  } catch {
    return null;
  }
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/** Validate a candidate without mutating the active selection or its error. */
async function readRecipes(file: File, t: TFunction) {
  if (!file.name.toLowerCase().endsWith('.zip')) {
    try {
      const parsed = parseRecipe(await readAsText(file));
      return parsed
        ? { recipes: [parsed], ignoredFiles: [] }
        : t('cocktails.importWizard.invalidFile');
    } catch {
      return t('cocktails.importWizard.fileReadError');
    }
  }
  try {
    // Loaded on demand: only ZIP imports need it.
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(file);
    const entries = Object.entries(zip.files).filter(
      ([name, entry]) => name.endsWith('.json') && !entry.dir,
    );
    if (!entries.length) return t('cocktails.importWizard.zipNoRecipes');
    const texts = await Promise.all(entries.map(([, entry]) => entry.async('text')));
    const parsed = texts.map(parseRecipe);
    const recipes = parsed.filter((recipe) => recipe !== null);
    if (!recipes.length) return t('cocktails.importWizard.zipNoValidRecipes');
    const ignoredFiles = entries.filter((_, i) => !parsed[i]).map(([name]) => name);
    return { recipes, ignoredFiles };
  } catch {
    return t('cocktails.importWizard.zipReadError');
  }
}

interface IgnoredFilesProps {
  accepted: number;
  files: string[];
}

/** What a partly readable archive leaves out. Only names: the faulty contents stay hidden. */
function IgnoredFiles({ accepted, files }: IgnoredFilesProps) {
  const { t } = useTranslation();
  if (files.length === 0) return null;
  const ignored = t('cocktails.importWizard.ignoredFiles', { count: files.length });
  return (
    <Alert
      tone="warning"
      title={`${t('cocktails.importWizard.acceptedRecipes', { count: accepted })} · ${ignored}`}
    >
      {/* Focusable: Safari does not let the keyboard scroll a list without a focusable item */}
      <ul
        tabIndex={0}
        aria-label={ignored}
        className="max-h-[30vh] overflow-y-auto space-y-1 text-xs wrap-anywhere"
      >
        {files.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </Alert>
  );
}

export default function ImportStepUpload({
  recipes,
  ignoredFiles = [],
  onLoaded,
  onNext,
  onReading,
  replaceSelection,
}: ImportStepUploadProps) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>();
  // Keep the first read alive while validating a proposed replacement. A
  // token identifies an attempt even when two drops contain the same File.
  const selected = useRef<symbol | undefined>(undefined);
  const candidate = useRef<symbol | undefined>(undefined);
  const promote = useRef<(() => boolean) | undefined>(undefined);
  useLayoutEffect(
    () => () => {
      selected.current = undefined;
      candidate.current = undefined;
      promote.current = undefined;
    },
    [],
  );

  const beginRead = () => {
    promote.current = undefined;
    const id = Symbol();
    if (selected.current || recipes.length) candidate.current = id;
    else selected.current = id;
    onReading?.(true);
    setError(null);
    return id;
  };

  const failedRead = (message: string, replacing: boolean) => {
    if (!replacing) {
      if (promote.current?.()) return;
      // If the candidate is still being read, its own result will determine
      // both the selection and the error shown for it.
      selected.current = candidate.current;
      candidate.current = undefined;
      if (selected.current) return;
      onReading?.(false);
    }
    setError(message);
  };

  const handleFile = async (file: File) => {
    const id = beginRead();
    const result = await readRecipes(file, t);
    const replacing = candidate.current === id;
    if (!replacing && selected.current !== id) return;
    if (replacing) candidate.current = undefined;
    if (typeof result === 'string') return failedRead(result, replacing);
    const apply = () => {
      promote.current = undefined;
      selected.current = id;
      setFileName(file.name);
      onReading?.(false);
      onLoaded(result.recipes, result.ignoredFiles);
      return true;
    };
    // An exit question can prevent the replacement from being offered.
    // Only if the original fails, keep this sole usable result without
    // answering that exit. An offered replacement owns its own decision.
    if (replacing && replaceSelection) promote.current = replaceSelection(apply) ?? apply;
    else apply();
  };

  const handleReject = () => {
    candidate.current = undefined;
    setError(t('cocktails.importWizard.invalidFile'));
  };

  const isBatch = recipes.length > 1;
  const recipe = recipes.length === 1 ? recipes[0] : null;

  return (
    <div className="space-y-6">
      <FileDropzone
        accept=".json,.zip"
        onFile={handleFile}
        onReject={handleReject}
        label={t('cocktails.importWizard.dropzone')}
        fileName={fileName}
      />

      {error && <Alert tone="danger">{error}</Alert>}

      <IgnoredFiles accepted={recipes.length} files={ignoredFiles} />

      {isBatch && (
        <div className="bg-surface-2 border border-line rounded-card p-5 space-y-3">
          <h3 className="eyebrow">
            {t('cocktails.importWizard.batchPreview', { count: recipes.length })}
          </h3>
          <ul className="space-y-1.5">
            {recipes.map((r, i) => (
              <li key={i} className="text-sm text-fg-soft flex items-center gap-2">
                <span className="text-fg-muted font-mono text-xs w-5 text-right">#{i + 1}</span>
                <span className="font-serif">{r.cocktail.name}</span>
                <span className="text-fg-muted text-xs">
                  (
                  {t('cocktails.importWizard.ingredientCount', {
                    count: r.cocktail.ingredients.length,
                  })}
                  )
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {recipe && (
        <div className="bg-surface-2 border border-line rounded-card p-5 space-y-3">
          <h3 className="eyebrow">{t('cocktails.importWizard.preview')}</h3>
          <div>
            <p className="font-serif text-2xl font-semibold text-fg">{recipe.cocktail.name}</p>
            {recipe.cocktail.description && (
              <p className="text-sm text-fg-muted mt-1 italic">{recipe.cocktail.description}</p>
            )}
          </div>
          <div className="flex gap-4 text-sm text-fg-muted">
            <span>
              {t('cocktails.importWizard.ingredientCount', {
                count: recipe.cocktail.ingredients.length,
              })}
            </span>
            <span>
              {t('cocktails.importWizard.instructionCount', {
                count: recipe.cocktail.instructions.length,
              })}
            </span>
          </div>
          {recipe.cocktail.tags && recipe.cocktail.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {recipe.cocktail.tags.map((tag, i) => (
                <span
                  key={i}
                  className="bg-surface-2 text-fg-soft text-xs px-2 py-0.5 rounded-full"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {recipes.length > 0 && (
        <div className="flex justify-end">
          <Button onClick={onNext}>{t('cocktails.importWizard.next')}</Button>
        </div>
      )}
    </div>
  );
}
