export interface BelkaMacCameraStatus {
  platform: 'darwin';
  state: 'component-present' | 'component-missing' | 'unsupported-host';
  hostBundleID: string;
  teamID: string;
  extensionBundleID: 'tw.belka.avatar-cam.camera-extension';
  cameraName: 'Belka Avatar Cam';
  extensionEmbedded: boolean;
  hostInApplications: boolean;
  /** Read-only bundle inspection cannot establish activation or approval. */
  activationState: 'unknown';
  requiresSystemApproval: true;
}
export type BelkaMacOperation = 'activate' | 'deactivate';
export interface BelkaMacRequestEvent {
  state: 'waiting-user-approval' | 'completed' | 'reboot-required' | 'error';
  operation: BelkaMacOperation;
  requestId: string;
  terminal: boolean;
  error?: { code: 'activation-failed'; domain: string; nativeCode: number; message: string };
}
export function status(): BelkaMacCameraStatus;
/** Invoke only from an explicit user action in the installed, signed outer Electron main process.
 * Synchronous Error.code: unsupported-host, component-missing, request-pending, invalid-operation, bridge-failed.
 * callback receives one event object, not Node's (error, data) pair. Completion is not meeting receiver acceptance.
 */
export function request(operation: BelkaMacOperation, callback: (event: BelkaMacRequestEvent) => void): {
  requestId: string; operation: BelkaMacOperation; accepted: true;
};
