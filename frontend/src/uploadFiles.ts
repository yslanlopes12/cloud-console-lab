export type UploadFile = { path: string; file: File };

// Publish a dist build at the selected destination while keeping its internal paths.
export function destinationFiles(files: UploadFile[], prefix: string) {
  const hasBuild = files.some(item => item.path === "dist/index.html");
  return files.map(({ path, file }) => ({
    key: prefix + (hasBuild && path.startsWith("dist/") ? path.slice(5) : path),
    file, progress: 0,
  }));
}

async function walk(entry: FileSystemEntry, parent: string): Promise<UploadFile[]> {
  const path = parent + entry.name;
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    return [{ path, file }];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const files: UploadFile[] = [];
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) return files;
    for (const child of batch) files.push(...await walk(child, path + "/"));
  }
}

export async function droppedFiles(transfer: DataTransfer): Promise<UploadFile[]> {
  // Capture handles during the drop event, before the data store becomes protected.
  const items = Array.from(transfer.items).filter(item => item.kind === "file");
  if (!items.length) return Array.from(transfer.files, file => ({ file, path: file.webkitRelativePath || file.name }));
  const groups = items.map(async item => {
    const entry = item.webkitGetAsEntry?.();
    if (entry) return walk(entry, "");
    const file = item.getAsFile();
    if (!file) throw new Error("FolderRead");
    return [{ file, path: file.webkitRelativePath || file.name }];
  });
  return (await Promise.all(groups)).flat();
}
