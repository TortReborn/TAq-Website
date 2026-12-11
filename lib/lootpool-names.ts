const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const TRAILING_ROMAN = /\s+(?:I|II|III|IV|V|VI|VII|VIII|IX|X)$/;

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

function splitCamelCase(value: string): string {
  return value
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function withTier(name: string, tier: string | undefined): string {
  return tier ? `${name} ${ROMAN[Number(tier)] || tier}` : name;
}

export function lootRewardDisplayName(raw: string): string {
  const name = raw.replace(/§[0-9a-fk-or]/gi, '').trim();

  const powder = /^(AIR|EARTH|FIRE|THUNDER|WATER) (\d+)$/.exec(name);
  if (powder) {
    return withTier(`${titleCase(powder[1])} Powder`, powder[2]);
  }

  const corkian = /^CORKIAN (AMPLIFIER|INSULATOR|SIMULATOR)(?: (\d+))?$/i.exec(name);
  if (corkian) {
    return withTier(`Corkian ${titleCase(corkian[1])}`, corkian[2]);
  }

  const mountFood = /^MOUNT_FOOD ([a-zA-Z]+?)(\d+)?$/.exec(name);
  if (mountFood) {
    return withTier(splitCamelCase(mountFood[1]), mountFood[2]);
  }

  const ingredientBag = /^[A-Z]+ IngredientBag(\d+)$/.exec(name);
  if (ingredientBag) {
    return withTier('Ingredient Bag', ingredientBag[1]);
  }

  const trinket = /^[A-Z]+ ([A-Za-z]+)$/.exec(name);
  if (trinket && /[a-z][A-Z]/.test(trinket[1])) {
    return splitCamelCase(trinket[1]);
  }

  return name;
}

export function lootIconLookupNames(displayName: string): string[] {
  const names = [displayName];
  const withoutTier = displayName.replace(TRAILING_ROMAN, '');
  if (withoutTier !== displayName) {
    names.push(withoutTier);
  }
  if (/^Broken .+ Key$/.test(displayName)) {
    names.push('Broken Dungeon Key');
  }
  return names;
}
