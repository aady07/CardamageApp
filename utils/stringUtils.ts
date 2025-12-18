/**
 * Utility functions for string manipulation
 */

/**
 * Capitalizes only lowercase letters in a string, keeps uppercase letters as-is
 * Example: "dl8car6251" -> "DL8CAR6251"
 * Example: "DL8car6251" -> "DL8CAR6251"
 * Example: "DL8CAR6251" -> "DL8CAR6251" (no change)
 */
export function capitalizeCarNumber(carNumber: string): string {
  if (!carNumber) return carNumber;
  
  return carNumber
    .split('')
    .map(char => {
      // If character is lowercase letter, capitalize it
      if (char >= 'a' && char <= 'z') {
        return char.toUpperCase();
      }
      // Otherwise keep as-is (uppercase, numbers, special chars)
      return char;
    })
    .join('');
}
