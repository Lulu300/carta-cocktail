// Invented sentences for the synthetic recipes, picked by the index of the recipe alone: it reads
// the same in every menu size and every run. The three parts of a description have lengths without
// a common divisor, so 120 recipes have 120 descriptions. A step sentence comes back after 35 to 56
// recipes and its halves sooner, as bars repeat their gestures, but never the same four steps.
const OPENINGS = [
  'Un sour vif et mousseux, mené par le citron jaune',
  'Long drink léger, à mi-chemin entre la limonade et le tiki',
  'Recette courte et sèche qui laisse parler l’alcool de base',
  'Notre version d’un classique des années 1920, un peu moins sucrée',
  'Mélange herbacé où le basilic remplace la menthe habituelle',
  'Cocktail doux et rond, proche d’un dessert sans être lourd',
  'Une création de l’été dernier, gardée à la demande des habitués',
];
const TASTES = [
  'l’attaque est acidulée, puis viennent des notes de miel et de poivre',
  'on y retrouve la vanille, le bois et une pointe d’orange amère',
  'le gingembre pique juste assez pour réveiller le fruit',
  'la finale reste longue, saline et légèrement fumée',
  'le concombre apporte de la fraîcheur sans masquer les agrumes',
  'l’amertume du bitter équilibre un sirop maison à la cannelle',
  'le fruit de la passion domine, soutenu par une touche de coco',
  'des arômes de fleur de sureau, de poire et de thé blanc',
];
const OCCASIONS = [
  'À essayer en début de soirée.',
  'Parfait avec une planche de fromages.',
  'Se boit bien frappé, sans attendre.',
  'Peut se préparer sans alcool sur demande.',
  'Contient du blanc d’œuf.',
  'Idéal en terrasse quand il fait chaud.',
  'Servi dans un grand verre à partager.',
  'Plutôt pour les amateurs de saveurs corsées.',
  'Accompagne très bien un dessert au chocolat.',
];

const PREPARATIONS = [
  'Presser le citron et filtrer le jus',
  'Écraser doucement les fruits au fond du shaker',
  'Refroidir le verre avec quelques glaçons',
  'Tapoter les herbes entre les mains pour libérer leur parfum',
  'Givrer la moitié du bord avec du sel fin',
  'Dissoudre le sucre dans un trait d’eau tiède',
  'Couper une rondelle épaisse et la réserver',
];
const POURS = [
  'verser ensuite les alcools, du plus léger au plus fort',
  'ajouter le sirop, puis compléter avec le reste des ingrédients',
  'mesurer chaque dose au jigger, sans déborder',
  'réunir tous les liquides sauf l’eau gazeuse',
  'incorporer le jus en dernier pour garder sa fraîcheur',
  'mettre deux traits de bitter avant l’alcool principal',
  'doser le sucre selon l’acidité du fruit',
  'laisser infuser une minute à température ambiante',
];
const MIXES = [
  'Secouer énergiquement avec beaucoup de glace',
  'Remuer à la cuillère dans le verre à mélange',
  'Frapper une première fois sans glace, puis une seconde avec',
  'Mixer avec une poignée de glace pilée',
  'Transvaser d’un shaker à l’autre en levant le bras',
];
const DURATIONS = [
  'pendant une dizaine de secondes',
  'jusqu’à ce que le métal devienne givré',
  'pendant trente secondes, sans casser les glaçons',
  'le temps d’obtenir une mousse fine et régulière',
  'une vingtaine de tours suffisent',
  'en goûtant pour surveiller la dilution',
  'jusqu’à une texture lisse et bien froide',
];
const STRAINS = [
  'Filtrer à la passoire fine dans une coupe',
  'Verser sans filtrer dans un verre tumbler',
  'Passer deux fois pour retirer la pulpe, dans un verre à pied',
  'Servir sur un gros glaçon dans un verre bas',
  'Répartir dans un verre haut rempli de glace neuve',
  'Couler lentement le long de la cuillère dans une flûte',
  'Vider le shaker d’un geste dans une tasse en cuivre',
  'Transférer dans un verre tiki garni de glace pilée',
];
const TOP_UPS = [
  'allonger d’un peu d’eau gazeuse bien fraîche.',
  'laisser la mousse remonter quelques instants.',
  'compléter au ginger beer jusqu’à un doigt du bord.',
  'déposer un trait de vin rouge en surface.',
  'vérifier le niveau et ajuster avec le jus restant.',
];
const GARNISHES = [
  'Décorer d’un zeste d’orange exprimé au-dessus du verre',
  'Poser une tranche de concombre roulée sur une pique',
  'Râper un peu de noix de muscade',
  'Ajouter une branche de romarin légèrement brûlée',
  'Glisser deux cerises au marasquin',
  'Finir avec trois grains de café',
  'Planter un bouquet de menthe tout près de la paille',
  'Parsemer de pétales comestibles',
  'Accrocher un quartier d’ananas au bord',
];
const SERVICES = [
  'servir aussitôt avec une paille courte.',
  'présenter sur un dessous de verre sec.',
  'proposer un verre d’eau à côté.',
  'annoncer les allergènes à table.',
];

const pick = (list, recipe) => list[recipe % list.length];

export function descriptionOf(recipe) {
  const [opening, taste] = [pick(OPENINGS, recipe), pick(TASTES, recipe)];
  return `${opening} : ${taste}. ${pick(OCCASIONS, recipe)}`;
}

/** The four steps of a recipe, in order. */
export function stepsOf(recipe) {
  return [
    `${pick(PREPARATIONS, recipe)}, ${pick(POURS, recipe)}.`,
    `${pick(MIXES, recipe)}, ${pick(DURATIONS, recipe)}.`,
    `${pick(STRAINS, recipe)}, puis ${pick(TOP_UPS, recipe)}`,
    `${pick(GARNISHES, recipe)}, puis ${pick(SERVICES, recipe)}`,
  ];
}
