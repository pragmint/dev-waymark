// The names the sync works with: the repo, the board, the App it runs as and its labels.

export const repository = { owner: 'pragmint', name: 'dev-waymark' };

/** The repository as `owner/name`, the way gh's `--repo` and the board's items name it. */
export const repositorySlug = `${repository.owner}/${repository.name}`;

/** The org project's number: https://github.com/orgs/pragmint/projects/3 */
export const boardNumber = 3;

/**
 * The board App the sync runs as. GitHub's GraphQL API names it without the `[bot]` suffix its REST
 * API adds, so both forms are the App.
 */
export const boardApp = 'dev-waymark-board';

/** The label that tells the sync to leave an issue alone. */
export const movesManually = 'moves-manually';

/** The label the sync adds when a person revives an issue. */
export const revivedLabel = 'revived';
