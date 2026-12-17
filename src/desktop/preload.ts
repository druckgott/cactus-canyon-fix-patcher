// The only bridge into the page: the path of a file dropped onto the window (FR-1).
import { contextBridge, webUtils } from 'electron';

contextBridge.exposeInMainWorld('ccfp', { pathOf: (file: File) => webUtils.getPathForFile(file) });
