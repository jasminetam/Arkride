# Security

## Reporting a vulnerability

Use GitHub private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue or pull request.

Say what is affected, how to reproduce it and what an attacker could do. Use invented data: no real keys, tokens or transcripts.

## Supported versions

Only the latest version is supported.

## Trust boundaries

- **Desktop.** Electron sandboxes the window, not omp, workers, terminals or tools. Commands run as your OS user. An isolated copy separates edits, not permissions: agents can still reach the original project and other accessible files. Fresh installs start with **Ask before any change** and workers disabled; when enabled, workers bypass those prompts. Check existing sessions and saved settings before use. Approval prompts are not a sandbox.
- **Browser and Orbit.** An approved extension profile has workspace access and shares tab titles and addresses even with the panel closed. Page control separately allows actions as the signed-in browser user. Orbit can start sessions and finalize changes. Its local token is readable by programs running as you. Trust the profile, host and phone as you would the desktop.
- **Providers.** omp manages provider credentials and sends prompts and code to selected providers. Local storage does not keep that content local. Check each provider's retention and data-use terms before sending private work.
- **NAS.** The owner login grants access to a shared workspace and provider accounts. Agents run as the container user with access to mounted files. Private `/config` holds credentials, history and the encryption key for the stored Open WebUI key. Closing a tab does not stop work.

See the [guide](docs/guide.md#privacy-and-security) for access controls, the [README](README.md#docker-on-unraid) for NAS setup and password reset, and [Contributing](CONTRIBUTING.md) for temporary development profiles and committed secrets.

## Operator policy

These are manual responsibilities for the desktop user or NAS owner. Arkride does not enforce the review, rotation, backup or expiry schedule below.

### Access and credentials

- Use a non-admin account and a dedicated browser profile. Treat repository files, imported instructions, web pages and tool output as untrusted. Review commands and destinations before approval. Disable page control and Orbit when not needed.
- Keep the NAS on a trusted LAN or VPN over verified HTTPS. Never publish its port or appdata, mount the Docker socket or grant access to unrelated shares.
- Use separate, least-privilege provider accounts and short-lived keys. Enter secrets only through account setup or a credential manager, never in prompts, project files or handoffs. Restrict access to Arkride and omp data, setup codes, TLS keys and backups to the owner.
- Every 30 days, review provider grants, usage, approved profiles, remote devices and share permissions. Revoke unused access and remove local account entries. Rotate long-lived API keys within 90 days: install and verify the replacement, then revoke the old key at the issuer. On suspected exposure or loss of access rights, revoke first, immediately. Removing a local entry does not revoke a remote grant.

### History and backups

- Review history weekly. Remove unneeded sessions immediately and expire them within 30 days of last activity. Include worker transcripts, tool output, attachments, omp history, screenshots, logs and exported handoffs on each device. Save wanted changes before removing a session: removal deletes its isolated copy. Archiving keeps it.
- Check downloads, synced folders, trash and snapshots separately. Local deletion is not secure erasure and does not recall provider records, shared exports or backups. Request remote deletion where available. Track any required legal hold separately, restrict access and delete when released.
- Back up daily when in use. Quit desktop and stop related omp processes before copying project folders and necessary Arkride and omp data. On NAS, stop the container, copy `/config` and `/projects` together, then restart. Encrypt backups separately from the source, keep the recovery key apart and restrict restore access. Review backup success weekly. Expire each backup and replica within 30 days of creation; deleted data may persist until then.
- Every 90 days, test restoring a known-good backup into an isolated location without network access. Verify files and permissions, remove expired records and discard the test copy. Before returning a restore to service, reset restored logins, replace restored secrets and reauthorize only needed accounts and devices. Never reactivate revoked credentials.

## Incident response

1. **Contain.** Stop sessions and workers. Use **Stop access** for the browser and turn off Orbit. The browser's **Stop** alone does not revoke workspace access or undo actions. Disconnect an affected host from the network or stop the NAS container. Check for surviving commands and external jobs.
2. **Revoke from a clean device.** Invalidate exposed provider keys, browser sessions and remote grants at their issuers. Check usage, charges and published changes. If appdata or a backup leaked, assume its credentials are exposed. Reset the NAS owner password and replace affected TLS and backup keys before reconnecting.
3. **Preserve and report privately.** Record times, versions, affected systems and actions taken. Keep only necessary evidence encrypted with access limited to responders. Redact secrets, personal data and private code. Notify affected owners and providers promptly; report suspected Arkride flaws through the private channel above with an invented example. Do not attach raw logs, profiles or backups.
4. **Recover.** Fix the cause, rebuild compromised hosts from trusted media and install the latest release. Follow the restore procedure above. Review project changes, startup commands and tool settings before resuming. Test with invented data, check that old access fails and monitor activity and billing daily for seven days. Delete incident evidence within 30 days of closure unless a hold applies.
