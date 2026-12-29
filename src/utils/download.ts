/** Offers `content` to the user as a file download. */
export const downloadFile = (
  name: string,
  content: string | ArrayBuffer,
  type: string
) => {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

type SaveFilePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<FileSystemFileHandle>;

/** Chromium only; other browsers can just download under a chosen name. */
export const getSaveFilePicker = (): SaveFilePicker | undefined =>
  (window as Window & { showSaveFilePicker?: SaveFilePicker })
    .showSaveFilePicker;

/** Returns the saved file name, or null when the user cancels the dialog. */
export const saveBinaryAs = async (
  picker: SaveFilePicker,
  suggestedName: string,
  content: ArrayBuffer
) => {
  let handle: FileSystemFileHandle;
  try {
    handle = await picker.call(window, {
      suggestedName,
      types: [
        {
          description: "ROM binary",
          accept: { "application/octet-stream": [".bin"] },
        },
      ],
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") return null;
    throw error;
  }
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
  return handle.name;
};
