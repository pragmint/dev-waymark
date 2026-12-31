# Calling dev-waymark's CI from a client's own GitHub organisation

Research for [#132](https://github.com/pragmint/dev-waymark/issues/132). Read from the live pages on 2026-12-31.
It gives facts for the choice between a reusable workflow, a composite action and a plain command. It does not make the choice.

The setup: a private repo in the client's own organisation, on github.com, runs code from the public repo `pragmint/dev-waymark`.
The two organisations share no enterprise.

Each claim links to its source. "Inference" marks a conclusion we drew from the sources. "Not documented" means we found no page that settles it.

## Short answers

1. **Calling.** Yes. A private repo can call a reusable workflow, or an action in a subfolder, from a public repo in another organisation. The client's organisation or enterprise can block it with its Actions policy. The client would then have to allowlist `pragmint/dev-waymark`.
2. **Pinning.** `uses:` takes no variables or expressions, so it can't read `.waymark-ref`. The version must be written in the workflow file. A called workflow can learn its own commit from `job.workflow_sha`, new in September 2026. An action finds its own files through `github.action_path`.
3. **Secrets.** `secrets: inherit` is documented only inside one organisation or enterprise, so don't count on it here. Secrets must be passed by name, and the called workflow must declare each name. That is a poor fit for connector secrets with unknown names. A step in the client's own workflow can use any secret by name.
4. **Cloud login.** `sub`, `repository` and `ref` name the client's repo. Only `job_workflow_ref` names dev-waymark. AWS can match either. **Repos created after 15 July 2026 have a new `sub` format with IDs in it, so the trust policy in our template README won't match a new client repo.**
5. **Schedules and the rest.** `schedule` stays in the client's repo. `timeout-minutes` goes in the called workflow. `concurrency` can go in either. `permissions` must be granted by the caller, and the called workflow can only reduce them.
6. **Upgrades.** Dependabot and Renovate both bump actions and reusable workflows, by tag or by SHA. Renovate reads `.waymark-ref` only with a custom rule, and nothing documents Dependabot reading it. `pragmint/dev-waymark` has no tags or releases today, and both tools work best with them.

## Side by side

| Question                                | Reusable workflow                                   | Composite action                              | Plain command (checkout, then `run:`)                  |
| --------------------------------------- | --------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------ |
| Version from a file or variable         | No                                                  | No, unless checked out first and used by path | Yes, in `actions/checkout`'s `ref:`                    |
| Finds matching pipeline code            | `job.workflow_sha`, then a checkout                 | `github.action_path`, in the same repo        | It is the checkout                                     |
| Secrets with names unknown in advance   | Each must be declared by dev-waymark                | Passed as inputs, or used in a separate step  | Client names them in the step's `env:`                 |
| Allowlist entry for dev-waymark needed  | Yes, if the client restricts actions                | Yes, if the client restricts actions          | No (inference), but `actions/checkout` must be allowed |
| "Pin to a full SHA" policy              | Tag is still allowed                                | SHA or lockfile needed                        | Applies only to the actions it uses                    |
| Lockfile covers it                      | No                                                  | Yes, with the actions it uses                 | Only the actions it uses                               |
| Client's self-hosted runners            | Documented only when both repos have the same owner | Client's own job, so yes (inference)          | Client's own job, so yes (inference)                   |
| Owns job timeout, permissions, job list | Yes, within what the caller grants                  | No, the client's workflow does                | No, the client's workflow does                         |
| Upgrade bots                            | Both                                                | Both                                          | Renovate with a custom rule; Dependabot not documented |
| `job_workflow_ref` names dev-waymark    | Yes                                                 | No (inference)                                | No (inference)                                         |

The sections below give the sources.

## 1. Calling across organisations

**What works**

- A reusable workflow in a public repo can be called if the caller's organisation allows public reusable workflows. A private caller can use workflows in public repos. ([reusing workflow configurations](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#access-to-reusable-workflows))
- The form is `{owner}/{repo}/.github/workflows/{file}@{ref}`. The file must sit directly in `.github/workflows`; subfolders aren't supported. ([reuse workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows))
- An action in a subfolder of a public repo is `{owner}/{repo}/{path}@{ref}`. ([workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#example-using-a-public-action-in-a-subdirectory))
- GitHub-hosted runners are chosen in the caller's context and billed to the caller. ([same reference](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#how-reusable-workflows-use-runners))
- A called workflow reads `vars` from the caller's repo, not its own. ([variables](https://docs.github.com/en/actions/reference/workflows-and-actions/variables#configuration-variable-precedence)) The caller's workflow-level `env` does not reach it. ([limitations](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#limitations-of-reusable-workflows))

**What can block it**

Each of these can be set by the enterprise or the organisation, and the allowed-actions ones by the repo too. An enterprise policy can override the organisation's settings.
([organisation](https://docs.github.com/en/organizations/managing-organization-settings/disabling-or-limiting-github-actions-for-your-organization),
[enterprise](https://docs.github.com/en/enterprise-cloud@latest/admin/enforcing-policies/enforcing-policies-for-your-enterprise/enforcing-policies-for-github-actions-in-your-enterprise),
[repo](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository))

- **Actions disabled.** Nothing runs.
- **Only the organisation's or enterprise's own actions.** This blocks dev-waymark. It also blocks `actions/checkout`, so our template would fail today.
- **Own actions plus an allowlist.** The client must add an entry such as `pragmint/dev-waymark**@*`, modelled on GitHub's own example for a repo. Entries can also name one file and one tag or SHA, and `!` blocks a pattern. An entry for one SHA would need editing at each upgrade (inference).
- **Require a full-length SHA.** Actions must be pinned by SHA. Reusable workflows can still be called by tag.
- **Require lockfile.** A separate, newer policy. If a called reusable workflow isn't in the lockfile of its own repo, the caller's run is blocked. So dev-waymark would have to keep its own `actions.lock`. ([governing execution](https://docs.github.com/en/actions/how-tos/administer/control-workflow-execution#require-lockfile))
- **Restrict actors or events.** The same page lets a client limit who and which events may start a workflow.

These policies are described as covering actions and reusable workflows. Nothing says they inspect `run:` steps, so a plain command needs no dev-waymark entry (inference).

**Other limits**

- **Self-hosted runners.** The docs give a called workflow access to the caller's self-hosted runners when both have the same owner. They say nothing for different owners. ([runners](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#self-hosted-runners)) This matters if a client must run inside its own network.
- **Renames.** Actions and reusable workflows don't follow redirects. Renaming the dev-waymark repo or its owner breaks every caller. ([access](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#access-to-reusable-workflows))
- **Going private.** Sharing from a private repo is described for repos with the same owner. If dev-waymark went private, cross-organisation calls would lose their documented route (inference). ([repo settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository#allowing-access-to-components-in-a-private-repository))

## 2. Pinning and self-identity

**`uses:` can't be dynamic**

- For a reusable workflow, the ref is a SHA, a tag or a branch name. Contexts and expressions aren't allowed. Neither are `refs/heads/` or `refs/tags/` prefixes. ([`jobs.<job_id>.uses`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_iduses))
- For a step, the docs rule out the `env` context in `uses`. ([`env` context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#env-context)) `steps.uses` is also missing from the table of keys that accept contexts. ([availability](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability))

**What can be dynamic**

- `steps.with` accepts expressions, including step outputs. (Same table.) So `actions/checkout` can take its `ref:` from a file. Our `setup-pipeline` action already does this with `.waymark-ref`.
- An action that has been checked out can be run by its local path. GitHub shows this pattern for private actions. ([example](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#example-using-an-action-inside-a-different-private-repository-than-the-workflow)) So a file can choose an action's version indirectly. It can't choose a reusable workflow's version this way.

**How a called workflow learns its own commit**

| Source                                    | What it gives                                   | Who can use it                                             |
| ----------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------- |
| `job.workflow_sha`                        | Commit of the file that defines the current job | Steps in the job. github.com, not GitHub Enterprise Server |
| `job.workflow_repository`                 | `owner/repo` of that file                       | Same                                                       |
| `job.workflow_ref`, `.workflow_file_path` | Its full ref, and its path                      | Same                                                       |
| `github.workflow_sha`, `github.sha`       | The **caller's** values, so the wrong ones here | Any workflow                                               |
| `job_workflow_sha`, `job_workflow_ref`    | The same facts, as claims in the OIDC token     | Whoever receives the token; needs `id-token: write`        |

- The four `job.workflow_*` properties were announced on [3 September 2026](https://github.blog/changelog/2026-09-03-github-actions-early-september-2026-updates/).
- GitHub's own example checks out `job.workflow_repository` at `job.workflow_sha`, to get files that live beside the workflow. This is exactly our case. ([example](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#example-usage-of-job-context-workflow-identity))
- In a called workflow the `github` context always belongs to the caller. ([`github` context](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#github-context))
- The `job` context works in step keys such as `with`, `env` and `run`. It is not available in the job's own `env`, `if` or `timeout-minutes`. ([availability](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability))
- The OIDC claims are listed in the [OIDC reference](https://docs.github.com/en/actions/reference/security/oidc#custom-claims-provided-by-github). With `job.workflow_sha` there is no need to decode a token for this.

**How an action finds its own code**

- `github.action_path` is the folder the composite action runs from. The docs say it can be used to reach other files in the action's repo. `github.action_ref` is the ref as called, such as `v2`, so it may not be a SHA. ([`github` context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#github-context))
- So a composite action in dev-waymark could run `pipeline/` from its own copy, with no second checkout and no chance of a mismatch (inference from the first point).

**Sibling files at the same commit**

- `uses: $/path` means "this file's own repo, at the running commit". In a called workflow it resolves to the called repo, not the caller's. A `./path` step resolves to the caller's checked-out workspace instead. ([self reference](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#example-using-an-action-in-the-same-repository-as-the-workflow-at-the-running-commit-recommended)) So dev-waymark's workflow can use dev-waymark's action without repeating a version. Not on GitHub Enterprise Server.

## 3. Secrets

**Reusable workflow**

- Secrets aren't passed automatically. ([using secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets))
- `secrets: inherit` is documented for repos in one organisation, or for organisations in one enterprise. A client's organisation is neither. ([`secrets.inherit`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idsecretsinherit))
- Passing by name has no such limit in the docs. GitHub's nested example passes a named secret to a workflow in `different-org`. ([nested workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#passing-secrets-to-nested-workflows))
- Passing a secret the called workflow doesn't declare is an error. ([`workflow_call.secrets`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onworkflow_callsecrets))
- The caller picks the value for each declared name. `jobs.<job_id>.secrets.<secret_id>` accepts expressions, including `secrets`. ([syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idsecretssecret_id))

**Names we don't know in advance**

Through a reusable workflow, the documented parts leave three options (inference):

- Declare each new connector's secrets in dev-waymark. Each custom connector then needs a dev-waymark release.
- Declare a few spare optional names, and let the client map its secrets onto them.
- Declare one secret that carries a bundle, such as JSON. GitHub advises against structured secrets, because log redaction looks for the exact value and can miss the parts. ([secure use](https://docs.github.com/en/actions/reference/security/secure-use#use-secrets-for-sensitive-information)) One secret is also limited to 48 KB. ([limits](https://docs.github.com/en/actions/reference/security/secrets#limits-for-secrets))

**Composite action**

- It can't read the `secrets` context. Each secret must be passed as an input. ([`secrets` context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#secrets-context)) Input names have the same "known in advance" problem.
- A later step in the same job doesn't. The client's own workflow can call the action for setup, then run the pipeline in its own step.

**Plain command, or a step in the client's workflow**

- `steps.env` accepts the `secrets` context. ([availability](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability)) The client writes any names it likes, and dev-waymark never sees the list. Our template works this way today.

## 4. Cloud login (OIDC)

**What the token says**

In a job from a called workflow, the standard claims describe the caller. One extra claim describes the called workflow. ([OIDC with reusable workflows](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-with-reusable-workflows#how-the-token-works-with-reusable-workflows))

| Claim                                                       | Names                                                     |
| ----------------------------------------------------------- | --------------------------------------------------------- |
| `sub`, `repository`, `repository_id`, `repository_owner_id` | The client's repo and organisation                        |
| `ref`, `workflow`, `event_name`                             | The client's branch, workflow and trigger                 |
| `job_workflow_ref`                                          | `pragmint/dev-waymark/.github/workflows/<file>.yml@<ref>` |
| `job_workflow_sha`                                          | The commit of that file                                   |

For a workflow outside the caller's organisation or enterprise, the **caller** must set `id-token: write` at workflow or job level. ([OIDC reference](https://docs.github.com/en/actions/reference/security/oidc#reusable-workflows))

**The `sub` format has changed**

- Repos created after 15 July 2026 get IDs in `sub`: `repo:ORG@ORG-ID/REPO@REPO-ID:ref:refs/heads/main`. Repos renamed or transferred after that date move to it too. Older repos keep the old form unless they opt in. ([immutable subject claims](https://docs.github.com/en/actions/reference/security/oidc#immutable-subject-claims), [changelog](https://github.blog/changelog/2026-04-23-immutable-subject-claims-for-GitHub-actions-oidc-tokens/))
- No client repo exists yet, so every one will use the new form.
- `pipeline/templates/client-app/README.md`, step 6, still gives the old form, `repo:<org>/<this repo>:ref:refs/heads/main`. It must change whichever option wins.

**What AWS can match**

- AWS lists these GitHub keys: `actor`, `actor_id`, `job_workflow_ref`, `repository`, `repository_id`, `repository_owner_id`, `workflow`, `ref`, `environment` and `enterprise_id`, plus `sub` and `aud`. ([IAM condition keys](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_iam-condition-keys.html#condition-keys-wif), [STS reference](https://docs.aws.amazon.com/service-authorization/latest/reference/list_sts.html))
- `job_workflow_sha` and `event_name` are not on the list.
- GitHub's AWS page still says AWS doesn't support custom claims. ([GitHub](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)) The two disagree. AWS owns its condition keys, so we follow AWS.
- AWS rejects a new or changed trust policy that doesn't check `sub` or `job_workflow_ref`. ([shared-provider controls](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_providers_oidc_secure-by-default.html)) Its role guide mentions only `sub`, and says it can't be just a wildcard. ([role guide](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_create_for-idp_oidc.html#idp_oidc_Create_GitHub)) Checking `sub` satisfies both pages.
- AWS advises using the immutable IDs rather than names alone. (IAM condition keys page.)

**What a client's trust policy needs**

```json
"Condition": {
  "StringEquals": {
    "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
    "token.actions.githubusercontent.com:sub": [
      "repo:ORG@ORG-ID/REPO@REPO-ID:ref:refs/heads/main",
      "repo:ORG@ORG-ID/REPO@REPO-ID:pull_request"
    ]
  }
}
```

- We assembled this from the documented parts. The combined `pull_request` form with IDs isn't shown in GitHub's examples.
- It is the same for all three options, because `sub` names the client's repo in each (inference).
- If the job uses a GitHub environment, `sub` ends in `environment:NAME` instead. ([subject examples](https://docs.github.com/en/actions/reference/security/oidc#example-subject-claims))
- With a reusable workflow, the client can also require `job_workflow_ref`. GitHub's examples show a branch ref or a SHA after the `@`. An exact match would need a trust policy edit at each upgrade; `StringLike` with `@*` would not (inference).
- **Never use `job_workflow_ref` alone.** dev-waymark is public, so anyone's repo can call its workflow and carry the same claim (inference).

## 5. Schedule, concurrency, timeout and permissions

A job that calls a workflow accepts only these keys: `name`, `uses`, `with`, `secrets`, `strategy`, `needs`, `if`, `concurrency`, `permissions` and `cache-mode`. ([supported keywords](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#supported-keywords-for-jobs-that-call-a-reusable-workflow))

| Setting           | With a reusable workflow                                         | With an action or a command |
| ----------------- | ---------------------------------------------------------------- | --------------------------- |
| `schedule`        | Caller                                                           | Client's workflow           |
| `concurrency`     | Caller, at workflow or calling-job level; the called job can too | Client's workflow           |
| `timeout-minutes` | Called workflow only                                             | Client's workflow           |
| `permissions`     | Caller sets the ceiling; called workflow can lower it            | Client's workflow           |

- **Schedule.** Scheduled runs use the latest commit on the default branch, and failure notices go to whoever last edited the cron line. ([`schedule`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)) The cron therefore has to be in the client's repo (inference). The called workflow gets the caller's event payload, so it can still read `github.event.schedule` to pick a full or incremental run. ([`workflow_call`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_call))
- **Concurrency.** Groups apply within a repository. By default one run may wait, and a newer one replaces it. A new `queue: max` setting lets up to 100 wait. ([`concurrency`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#concurrency)) `github.workflow` is the caller's name even in the called workflow. Don't use the same group in both with `cancel-in-progress: true`: the run cancels itself. (Supported keywords page.)
- **Timeout.** The calling job can't set it, so the limit must be in the called job. The value accepts `inputs` and `vars`, so a client can still adjust it. ([availability](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability)) The default is 360 minutes. ([`timeout-minutes`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idtimeout-minutes))
- **Permissions.** If the calling job sets none, the called workflow gets the default token permissions. It can lower them but never raise them. (Supported keywords page.) So the client's file must grant `contents: read` and `id-token: write`. If dev-waymark later needs another permission, every client file changes (inference).
- **Composite action.** Its documented keys are step-level ones such as `run`, `uses`, `env` and `if`. It has no job settings, and `timeout-minutes` isn't among its step keys. ([metadata syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/metadata-syntax#runs-for-composite-actions))

## 6. Upgrades

|                                   | Dependabot                                    | Renovate                                        |
| --------------------------------- | --------------------------------------------- | ----------------------------------------------- |
| Actions, including in a subfolder | Yes                                           | Yes                                             |
| Reusable workflows                | Yes                                           | Yes, as its own `workflow` type                 |
| Pinned by tag                     | Yes                                           | Yes                                             |
| Pinned by SHA, with `# v1.2.3`    | Yes, and updates the comment                  | Yes, and updates the SHA to match the tag       |
| Pinned by bare SHA                | Yes; if it has no tag, moves to latest commit | Off by default                                  |
| Local `./` references             | Ignored                                       | Not needed                                      |
| `.waymark-ref`                    | Not documented                                | Not by default; a custom regex rule can read it |

- **Dependabot sources:** [reusable workflows, by SHA or tag](https://github.blog/changelog/2023-03-13-dependabot-updates-support-reusable-workflows-for-github-actions/), [setup](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/secure-your-dependencies/auto-update-actions), [caveats](https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories#github-actions).
- **Dependabot alerts** fire only for semantic versions, not for SHA pins. ([secure use](https://docs.github.com/en/actions/reference/security/secure-use))
- **Renovate sources:** [github-actions manager](https://docs.renovatebot.com/modules/manager/github-actions/) and [regex manager](https://docs.renovatebot.com/modules/manager/regex/). A bare SHA needs a tag or branch name in a comment. A comment naming a branch, such as `# main`, gets commit updates only, with no versions.
- **Tag names.** Renovate documents prefixed tags such as `prefix-v1.0.1` and `prefix/v1.0.1`. That would allow a separate `pipeline-v…` series.
- **We have no tags.** `git ls-remote --tags` and `gh release list` on `pragmint/dev-waymark` both return nothing today. With a SHA pin and no tags, Dependabot would move each client to the newest commit, and Renovate would need the `# main` comment.
- **Lockfiles.** `.github/workflows/actions.lock` pins actions to commits, along with the actions they use. It does not pin reusable workflow calls; GitHub says to use a full SHA for those. ([lockfiles](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles)) Dependabot updates the lockfile in the same pull request. ([enforcing lockfiles](https://docs.github.com/en/actions/how-tos/administer/enforce-workflow-lockfiles#dependabot-version-updates)) Renovate does too, but calls its support experimental. (github-actions manager page.)

## Not documented

| Open question                                                                                                                              | Smallest experiment                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| What `secrets: inherit` does across unrelated organisations: an error, or empty values?                                                    | Call a public test workflow from a private repo in a second organisation with `inherit`. Have it print whether one dummy secret is empty.   |
| Does a client's allowlist, or its SHA rule, also apply to actions used **inside** our workflow or action, such as `astral-sh/setup-uv@v6`? | Allow only `pragmint/dev-waymark**@*` and GitHub's own actions, then call something that uses `setup-uv`. Repeat with the SHA rule on.      |
| Can a called workflow use the client's self-hosted runners when the owners differ?                                                         | Register one runner in the second organisation. Call a public workflow with `runs-on: self-hosted`.                                         |
| Does one secret holding `${{ toJSON(secrets) }}` pass cleanly, and are its parts still redacted in logs?                                   | Pass a bundle of dummy secrets, then echo one of the parsed values.                                                                         |
| Do the steps inside a composite action see `env:` set on the step that calls it? If so, unknown secrets could reach an action that way.    | Set a dummy `env` value on a `uses:` step. Print it from inside the action.                                                                 |
| Does the `job` context, including `job.workflow_sha`, work inside a composite action?                                                      | Print it from a composite action called by a called workflow.                                                                               |
| Does a workflow-level `concurrency` block in the called workflow take effect, and is its group counted in the caller's repo?               | Give a called workflow a top-level group and start two runs at once.                                                                        |
| What happens when caller and called share a group with `cancel-in-progress: false`? The docs warn only about `true`.                       | Use one group in both and see whether the run waits on itself.                                                                              |
| What does `job_workflow_ref` hold in a job that calls no reusable workflow? The docs define it only for jobs that do.                      | Request a token in an ordinary job and print only that claim.                                                                               |
| The exact `sub` for a pull request in a new repo.                                                                                          | Request a token from a pull request in a new repo and print only `sub`. GitHub's changelog also mentions a preview endpoint for the prefix. |
| Which branch Dependabot means by "latest commit" for an untagged SHA, and whether it understands prefixed tags such as `pipeline-v1.0.0`.  | Pin a test repo to an old commit, then add a prefixed tag, and read the pull requests.                                                      |

The second and third rows matter most. They decide whether a client with strict policies or its own runners can use a called workflow at all.
