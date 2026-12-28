import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useDiscardChanges } from '../../../hooks/useUnsavedChanges';
import type { MenuSection } from '../../../types';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Field from '../../ui/Field';
import IconButton from '../../ui/IconButton';
import Input from '../../ui/Input';
import Modal from '../../ui/Modal';
import FormError from '../FormError';
import { useConfirmDelete } from '../useConfirmDelete';
import { useFormTrigger } from '../useEntityForm';
import { moveSection } from './compositionGestures';
import ReorderButtons from './ReorderButtons';
import type { SectionContent } from './sectionContents';
import { useCompositionGesture } from './useCompositionGesture';
import { useMenuSections, type MenuSectionsMutations } from './useMenuSections';

interface MenuSectionsManagerProps {
  menuId: number;
  sections: MenuSection[];
  /** What guests get of each section, by id: a section without a visible item is not on the public menu. */
  contents: Map<number, SectionContent>;
  /** What the menu holds: picks the texts that say where the items of a deleted section go. */
  itemLabel: 'cocktails' | 'bottles';
}

/** Creates, renames, deletes and orders the sections of a menu. */
export default function MenuSectionsManager({
  menuId,
  sections,
  contents,
  itemLabel,
}: MenuSectionsManagerProps) {
  const { t } = useTranslation();
  const confirmDelete = useConfirmDelete();
  const mutations = useMenuSections(menuId);
  const { save } = useCompositionGesture(menuId);
  const [newName, setNewName] = useState<string | null>(null);
  const addButton = useFormTrigger<HTMLButtonElement>(newName !== null);
  const discard = useDiscardChanges(!!newName, newName);
  const close = () => setNewName(null);
  const cancel = () => discard(close);

  const move = (
    section: MenuSection,
    neighbour: MenuSection | undefined,
    direction: 'up' | 'down',
  ) => {
    if (!neighbour) return;
    const past = { key: String(section.id), neighbour: String(neighbour.id), direction };
    save(moveSection(past, { name: section.name, neighbour: neighbour.name }));
  };

  const remove = async (section: MenuSection) => {
    const consequence = t(`menus.sections.deleteConsequence.${itemLabel}`);
    if (await confirmDelete({ kind: 'menuSection', name: section.name, consequence })) {
      mutations.remove.mutate(section.id);
    }
  };

  return (
    <Card as="section" className="mb-6">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-lg font-semibold">{t('menus.sections.title')}</h2>
        <Button ref={addButton} variant="secondary" size="sm" onClick={() => setNewName('')}>
          {t('menus.sections.add')}
        </Button>
      </div>
      {/* Section names have no translations (decision of 2026-12-01): say so where they are written. */}
      <p className="mb-4 text-xs text-fg-muted">{t('menus.sections.writtenLanguage')}</p>
      {sections.length === 0 ? (
        <p className="text-center py-4 text-fg-muted text-sm">
          {t(`menus.sections.empty.${itemLabel}`)}
        </p>
      ) : (
        <ul className="space-y-2">
          {sections.map((section, index) => (
            <li
              key={section.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 rounded-control border border-line bg-surface-2"
            >
              <ReorderButtons
                label={section.name}
                onUp={() => move(section, sections[index - 1], 'up')}
                onDown={() => move(section, sections[index + 1], 'down')}
                disableUp={index === 0}
                disableDown={index === sections.length - 1}
              />
              <SectionName
                section={section}
                content={contents.get(section.id)}
                mutations={mutations}
                onDelete={() => remove(section)}
              />
            </li>
          ))}
        </ul>
      )}
      <Modal open={newName !== null} onClose={cancel} title={t('menus.sections.create')}>
        <SectionForm
          mutation={mutations.create}
          name={newName ?? ''}
          setName={setNewName}
          onCancel={cancel}
          onCreated={close}
        />
      </Modal>
    </Card>
  );
}

const HIDDEN_SECTION_HINTS: Partial<Record<SectionContent, string>> = {
  empty: 'menus.sections.emptyHint',
  nothingVisible: 'menus.sections.nothingVisible',
};

interface SectionNameProps {
  section: MenuSection;
  content?: SectionContent;
  mutations: MenuSectionsMutations;
  onDelete: () => void;
}

/** The name of a section, with its edit and delete buttons, or the rename field. */
function SectionName({ section, content, mutations, onDelete }: SectionNameProps) {
  const { t } = useTranslation();
  // The optimistic rename updates section.name before the server replies.
  const [draft, setDraft] = useState<{ initial: string; name: string; saving: boolean } | null>(
    null,
  );
  const discard = useDiscardChanges(!!draft && draft.name !== draft.initial, draft?.name);
  const renameButton = useFormTrigger<HTMLButtonElement>(draft !== null);
  const hiddenHint = content && HIDDEN_SECTION_HINTS[content];

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!draft || draft.saving || !draft.name.trim()) return;
    const pending = { ...draft, saving: true };
    setDraft(pending);
    // Independent edits share the mutation. Settle only this submission.
    void mutations.rename.mutateAsync({ id: section.id, name: draft.name.trim() }).then(
      () => setDraft((current) => (current === pending ? null : current)),
      () => setDraft((current) => (current === pending ? draft : current)),
    );
  };

  if (draft === null) {
    return (
      <>
        <div className="flex-1 min-w-0 break-words">
          <span className="font-medium">{section.name}</span>
          {hiddenHint && <p className="text-xs text-fg-muted">{t(hiddenHint)}</p>}
        </div>
        {/* On a phone the actions go to a second line, so the name keeps room. */}
        <div className="flex shrink-0 max-sm:w-full max-sm:justify-end">
          <IconButton
            ref={renameButton}
            icon="edit"
            label={t('menus.sections.rename', { name: section.name })}
            onClick={() => setDraft({ initial: section.name, name: section.name, saving: false })}
          />
          <IconButton
            icon="delete"
            variant="danger"
            label={t('menus.sections.delete', { name: section.name })}
            onClick={onDelete}
          />
        </div>
      </>
    );
  }

  return (
    <form onSubmit={save} className="flex flex-1 items-center gap-2">
      <Input
        value={draft.name}
        disabled={draft.saving}
        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        aria-label={t('menus.sections.name')}
        className="flex-1"
        autoFocus
      />
      <Button type="submit" size="sm" loading={draft.saving}>
        {t('common.save')}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => discard(() => setDraft(null))}>
        {t('common.cancel')}
      </Button>
    </form>
  );
}

interface SectionFormProps {
  name: string;
  setName: (name: string) => void;
  mutation: MenuSectionsMutations['create'];
  onCancel: () => void;
  onCreated: () => void;
}

function SectionForm({ mutation, onCancel, onCreated, name, setName }: SectionFormProps) {
  const { t } = useTranslation();
  // Two submits can precede the pending render. Each opening mounts a fresh form.
  const submitting = useRef(false);

  // The old dismiss button can still receive a click after a retry starts.
  // Only unmounting may detach the observer from an in-flight submission.
  const { error, isError, reset } = mutation;
  const dismissError = () => {
    if (!submitting.current) reset();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || submitting.current) return;
    submitting.current = true;
    mutation.mutate(trimmed, {
      onSuccess: onCreated,
      onError: () => {
        submitting.current = false;
      },
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label={t('menus.sections.name')} required>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={mutation.isPending}
          autoFocus
        />
      </Field>
      <FormError mutation={{ error, isError, reset: dismissError }} detach={reset} />
      <div className="flex justify-end gap-3">
        <Button variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={mutation.isPending}>
          {t('common.create')}
        </Button>
      </div>
    </form>
  );
}
