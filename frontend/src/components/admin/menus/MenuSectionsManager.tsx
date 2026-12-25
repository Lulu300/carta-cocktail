import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { MenuSection } from '../../../types';
import Button from '../../ui/Button';
import Card from '../../ui/Card';
import Field from '../../ui/Field';
import IconButton from '../../ui/IconButton';
import Input from '../../ui/Input';
import Modal from '../../ui/Modal';
import FormError from '../FormError';
import { useConfirmDelete } from '../useConfirmDelete';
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
  const [isCreating, setIsCreating] = useState(false);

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
        <Button variant="secondary" size="sm" onClick={() => setIsCreating(true)}>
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
      <Modal
        open={isCreating}
        onClose={() => setIsCreating(false)}
        title={t('menus.sections.create')}
      >
        <SectionForm
          mutation={mutations.create}
          onCancel={() => setIsCreating(false)}
          onSubmit={(name) =>
            mutations.create.mutate(name, { onSuccess: () => setIsCreating(false) })
          }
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
  const [draft, setDraft] = useState<string | null>(null);
  const hiddenHint = content && HIDDEN_SECTION_HINTS[content];

  const save = (event: FormEvent) => {
    event.preventDefault();
    const name = draft?.trim();
    if (name) mutations.rename.mutate({ id: section.id, name });
    setDraft(null);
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
            icon="edit"
            label={t('menus.sections.rename', { name: section.name })}
            onClick={() => setDraft(section.name)}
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
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        aria-label={t('menus.sections.name')}
        className="flex-1"
        autoFocus
      />
      <Button type="submit" size="sm">
        {t('common.save')}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
        {t('common.cancel')}
      </Button>
    </form>
  );
}

interface SectionFormProps {
  mutation: MenuSectionsMutations['create'];
  onCancel: () => void;
  onSubmit: (name: string) => void;
}

/** Mounted with the modal content: the field starts empty on every opening. */
function SectionForm({ mutation, onCancel, onSubmit }: SectionFormProps) {
  const { t } = useTranslation();
  const [name, setName] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) onSubmit(name.trim());
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label={t('menus.sections.name')} required>
        <Input value={name} onChange={(event) => setName(event.target.value)} autoFocus />
      </Field>
      <FormError mutation={mutation} />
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
