/**
 * The hidden input behind a FileDropzone. Its button opens the input, but `user.upload`
 * needs the input itself, which has no role nor name.
 */
export function getFileInput(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('No file input in the page');
  return input;
}
