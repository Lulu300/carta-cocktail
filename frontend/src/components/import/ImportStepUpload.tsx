import { useState, useRef, useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { CocktailExportFormat } from '../../types';
import Button from '../ui/Button';
import FileDropzone from './FileDropzone';
import Alert from '../ui/Alert';

interface ImportStepUploadProps {
  recipes: CocktailExportFormat[];
  onLoaded: (recipes: CocktailExportFormat[]) => void;
  onNext: () => void;
  onReading?: (reading: boolean) => void;
  replaceSelection?: (apply: () => void) => void;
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

export default function ImportStepUpload({
  recipes,
  onLoaded,
  onNext,
  onReading,
  replaceSelection,
}: ImportStepUploadProps) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>();
  const reading = useRef<File | null>(null);
  useLayoutEffect(
    () => () => {
      reading.current = null;
    },
    [],
  );

  const failed = (file: File, message: string) => {
    if (reading.current !== file) return;
    reading.current = null;
    onReading?.(false);
    setError(message);
  };

  const loadJson = async (file: File) => {
    let text: string;
    try {
      text = await readAsText(file);
    } catch {
      failed(file, t('cocktails.importWizard.fileReadError'));
      return;
    }
    const recipe = parseRecipe(text);
    if (recipe) loaded(file, [recipe]);
    else failed(file, t('cocktails.importWizard.invalidFile'));
  };

  const loadZip = async (file: File) => {
    try {
      // Loaded on demand: only ZIP imports need it
      const { default: JSZip } = await import('jszip');
      const zip = await JSZip.loadAsync(file);
      const jsonFiles = Object.entries(zip.files).filter(
        ([name, entry]) => name.endsWith('.json') && !entry.dir,
      );
      if (jsonFiles.length === 0) {
        failed(file, t('cocktails.importWizard.zipNoRecipes'));
        return;
      }
      const texts = await Promise.all(jsonFiles.map(([, entry]) => entry.async('text')));
      // Invalid files of the archive are left out; the others are imported
      const validRecipes = texts.map(parseRecipe).filter((recipe) => recipe !== null);
      if (validRecipes.length === 0) failed(file, t('cocktails.importWizard.zipNoValidRecipes'));
      else loaded(file, validRecipes);
    } catch {
      failed(file, t('cocktails.importWizard.zipReadError'));
    }
  };

  // The name shown is the one of the recipes listed below, not of a refused file
  const loaded = (file: File, recipes: CocktailExportFormat[]) => {
    if (reading.current !== file) return;
    reading.current = null;
    onReading?.(false);
    const apply = () => {
      setFileName(file.name);
      onLoaded(recipes);
    };
    if (replaceSelection) replaceSelection(apply);
    else apply();
  };

  const handleFile = (file: File) => {
    reading.current = file;
    if (!recipes.length) onReading?.(true);
    setError(null);
    if (file.name.toLowerCase().endsWith('.zip')) void loadZip(file);
    else void loadJson(file);
  };

  const handleReject = () => {
    reading.current = null;
    onReading?.(false);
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
