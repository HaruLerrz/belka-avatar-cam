/** Only explicit source-photo content limits may enter the optional external-AI workflow. */
export type SourcePhotoPreparationReason =
  | 'no-reliable-face' | 'multiple-faces' | 'eyes-too-small' | 'eye-geometry'
  | 'face-too-small' | 'head-tilt' | 'profile-view' | 'cropped-face'
  | 'source-resolution' | 'subject-separation' | 'transparent-background' | 'expression' | 'framing';

export class SourcePhotoNeedsPreparationError extends Error {
  readonly workflowGoal = 'photo-repair' as const;
  constructor(readonly reason: SourcePhotoPreparationReason, message: string) {
    super(message);
    this.name = 'SourcePhotoNeedsPreparationError';
  }
}
