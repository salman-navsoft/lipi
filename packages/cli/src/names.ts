/** Name conventions for generated code. */

/** Words of a name: `userProfile`, `user-profile`, `User Profile` → ['user', 'profile']. */
function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

export const kebab = (name: string): string => words(name).join('-');
export const pascal = (name: string): string =>
  words(name)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
export const camelCase = (name: string): string => {
  const p = pascal(name);
  return p.charAt(0).toLowerCase() + p.slice(1);
};

/**
 * Validates a generated item's name (the last path segment): letters,
 * digits and dashes, starting with a letter.
 */
export function checkName(name: string, what: string): void {
  if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(name) || words(name).length === 0) {
    throw new Error(
      `'${name}' is not a valid ${what} name: use letters, digits and dashes, starting with a letter.`,
    );
  }
}

/** npm package names (lower case, url-safe), for `lipi new`. */
export function checkPackageName(name: string): void {
  if (!/^[a-z][a-z0-9-._]*$/.test(name) || name.length > 214) {
    throw new Error(
      `'${name}' is not a valid project name: use lower-case letters, digits, '-', '.' and '_', starting with a letter.`,
    );
  }
}
