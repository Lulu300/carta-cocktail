// Required actions of docs/releases/v1.24.0.md (and the v1.24.0 section of UPGRADING.md).
export default {
  version: '1.24.0',
  releaseNotes: 'docs/releases/v1.24.0.md',
  // Same startup behaviour as v1.23.0, which inherits the profile of v1.12.0: no migration, no new
  // startup log line. Only the backup export and restore change, and the bench runs neither.
  profile: {},
  before: [
    { step: 'Before 1', action: 'manual', note: 'suspend the scheduled export and keep the last ZIP restored successfully: the bench schedules none' },
    {
      step: 'Before 2',
      action: 'copyDatabase',
      note: 'cold copy of both volumes: the bench copies the database only, not the photos, and stores nothing on another machine',
    },
    { step: 'Before 3', action: 'manual', note: 'new export script, its host commands and the temporary disk space: not checked by the bench' },
    { step: 'Before 4', action: 'updateCompose', generation: '1.8.0', note: 'compose file unchanged since v1.19.0, own changes kept, images pinned' },
  ],
  after: [
    { step: 'After 1', action: 'manual', note: 'version shown by /api/health: not read by the bench, which starts the images of the version by tag' },
    {
      step: 'After 2',
      action: 'manual',
      note: 'export a backup and restore it on a separate Compose project: not run by the bench, to do by hand before the final release',
    },
    { step: 'After 3', action: 'manual', note: 'enable the scheduled export again once the restore has worked: the bench schedules none' },
  ],
  // The backend starts without these actions: nothing may fail in naive mode.
  naiveMayFail: {},
};
