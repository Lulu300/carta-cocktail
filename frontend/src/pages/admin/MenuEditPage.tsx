import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { Cocktail, MenuCocktail, MenuDetail } from '../../types';
import { useCocktailsAvailability } from '../../queries/availability';
import Alert from '../../components/ui/Alert';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import AddCocktailModal from '../../components/admin/menus/AddCocktailModal';
import MenuCocktailLabel from '../../components/admin/menus/MenuCocktailLabel';
import MenuComposition from '../../components/admin/menus/MenuComposition';
import MenuEditorLayout from '../../components/admin/menus/MenuEditorLayout';
import MenuItemRow from '../../components/admin/menus/MenuItemRow';
import { countUnavailableToGuests } from '../../components/admin/menus/guestAvailability';
import { groupBySection } from '../../components/admin/menus/groupBySection';
import { cocktailGestures } from '../../components/admin/menus/compositionGestures';
import { useCompositionGesture } from '../../components/admin/menus/useCompositionGesture';

export default function MenuEditPage() {
  const { t } = useTranslation();
  const menuId = Number(useParams().id);

  return (
    <MenuEditorLayout
      key={menuId}
      menuId={menuId}
      itemLabel="cocktails"
      title={() => t('menus.edit')}
      header={(menu) => <UnavailableSummary menu={menu} />}
    >
      {(menu) => <MenuCocktails menu={menu} />}
    </MenuEditorLayout>
  );
}

/** How many cocktails guests see on the menu without being able to order them. */
function UnavailableSummary({ menu }: { menu: MenuDetail }) {
  const { t } = useTranslation();
  const { data: availabilities } = useCocktailsAvailability();
  const count = countUnavailableToGuests(menu.cocktails, availabilities);
  if (count === 0) return null;
  return (
    <Alert tone="warning" size="md" className="mb-6">
      {/* Quotes the label of the public menu itself, so both texts never drift apart. */}
      {t('menus.unavailableSummary', { count, label: t('public.unavailable') })}
    </Alert>
  );
}

/** The cocktails of the menu: every change is saved at once. */
function MenuCocktails({ menu }: { menu: MenuDetail }) {
  const { t } = useTranslation();
  const { save } = useCompositionGesture(menu.id);
  const availabilityQuery = useCocktailsAvailability();
  const [isAdding, setIsAdding] = useState(false);
  const { cocktails, sections } = menu;

  const add = (cocktail: Cocktail) => {
    setIsAdding(false);
    // The id comes with the server's answer; the editor never sends it.
    const added: MenuCocktail = {
      id: 0,
      menuId: menu.id,
      cocktailId: cocktail.id,
      cocktail,
      menuSectionId: null,
      position: cocktails.length,
      isHidden: false,
    };
    save(cocktailGestures.add(added, cocktail.name));
  };

  const nameOf = (item: MenuCocktail) =>
    item.cocktail?.name ?? t('menus.cocktailFallback', { id: item.cocktailId });

  const changeSection = (item: MenuCocktail, sectionId: number | null) => {
    const section = sections.find(({ id }) => id === sectionId)?.name ?? t('menus.sections.none');
    save(cocktailGestures.setSection(item.cocktailId, nameOf(item), sectionId, section));
  };

  return (
    <Card as="section">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold">{t('cocktails.title')}</h2>
        <Button variant="secondary" size="sm" onClick={() => setIsAdding(true)}>
          {t('menus.addCocktail')}
        </Button>
      </div>
      {cocktails.length === 0 ? (
        <p className="text-center py-8 text-fg-muted">{t('menus.noCocktails')}</p>
      ) : (
        <MenuComposition
          groups={groupBySection(cocktails, sections)}
          getKey={(item) => String(item.cocktailId)}
          onMove={(item, neighbour, move) =>
            save(cocktailGestures.move(move, { name: nameOf(item), neighbour: nameOf(neighbour) }))
          }
          renderItem={(item, move) => (
            <MenuItemRow
              label={nameOf(item)}
              isHidden={item.isHidden}
              onToggleHidden={() =>
                save(cocktailGestures.setHidden(item.cocktailId, nameOf(item), !item.isHidden))
              }
              sections={sections}
              sectionId={item.menuSectionId}
              onSectionChange={(sectionId) => changeSection(item, sectionId)}
              move={move}
              onRemove={() => save(cocktailGestures.remove(item.cocktailId, nameOf(item)))}
            >
              <MenuCocktailLabel
                cocktailId={item.cocktailId}
                name={nameOf(item)}
                availability={availabilityQuery.data?.[item.cocktailId]}
                availabilityLoading={availabilityQuery.isFetching}
              />
            </MenuItemRow>
          )}
        />
      )}
      <AddCocktailModal
        open={isAdding}
        onClose={() => setIsAdding(false)}
        excludedIds={cocktails.map((item) => item.cocktailId)}
        onAdd={add}
      />
    </Card>
  );
}
