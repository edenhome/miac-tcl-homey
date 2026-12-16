# TCL Home Aircon for Homey Pro

An independent Homey SDK v3 app for TCL Home air conditioners. Sign in once during pairing, see the account's supported aircons, and select one or several to add. The app uses the TCL Home cloud protocol, with no MQTT broker or device IP configuration.

**Community version 0.1.3.** Targets Homey Pro, Pro mini and Self-Hosted Server, with Homey firmware 12 or newer. The app builds, passes Homey's publish-level manifest validation, and has 29 automated tests. Installation and driver startup have been verified on a real Self-Hosted Server running Homey 13.5.5. Following the endpoint-format fix, the user confirmed that all account aircons appeared, devices were added, and operation was working. Version 0.1.3 was submitted to Athom for App Store certification on 16 December 2026, with automatic publication after approval. It is awaiting review and is not yet a public live release.

## Pairing

1. Install the development app on your Homey using the Homey CLI.
2. In Homey choose **Add device → TCL Home Aircon → TCL Home Aircon**.
3. Enter the same email and password used for TCL Home. OTP-only sign-in is not implemented; configure password login in TCL Home first.
4. Select the aircons you want to add from the list. Multiple selections are supported. Already paired aircons are excluded; offline aircons can still be selected.
5. Homey creates a separate device for each selection. No manual device IDs are required.

Only recognized aircon types are listed. A TCL account containing televisions or other products will not add them as aircons. Devices must already be paired in TCL Home. Models and account regions can vary; universal compatibility is not established.

## Device functions

- Power on/off (`onoff`).
- Setpoint (`target_temperature`): whole degrees from 16 to 31 °C.
- Room temperature (`measure_temperature`), exposed in Celsius even for units reporting Fahrenheit.
- Standard Homey capabilities make these functions available to supported Homey Flow cards and Insights.

Power and setpoint requests wait for a matching, online reported state for up to 30 seconds. A successful cloud publish alone is not treated as confirmation, and failed publishes are not automatically resent. If a value already matches, no new command is sent. Fan speed, operating mode and additional TCL features are outside this initial version.

Each added device polls every 30 seconds by default. Change this in its advanced settings (10–3600 seconds). Devices with the same account credentials share a login, cloud session, cached account catalog, and request queue. Status reads remain separate per aircon. Adding devices therefore increases cloud traffic. TCL's rate limits have not been established.

Cloud values are cached device reports, not guaranteed real-time measurements. An offline aircon or failed cloud read marks its Homey device unavailable and retains the last reported values. This integration requires internet access and is not a safety interlock.

## Install for testing

Install Node.js 24 LTS and Git on your development computer, then:

```sh
git clone https://github.com/edenhome/miac-tcl-homey.git
cd miac-tcl-homey
npm ci
npm test
npm run validate
npm run homey -- login
npm run homey -- select
npm run homey -- app install
```

Use your Homey account in the browser login, then select the intended Homey. Installation may replace an earlier development build of this same app ID. For live debugging use `npm run homey -- app run` instead; Homey CLI development mode may require Docker depending on the chosen run mode and hub.

`npm run build` generates `.homeybuild/`. `npm run validate` runs Homey's publish-level validator. The checked-in images are generated from original SVG artwork; regenerate with `npm run assets`. The Homey CLI is development tooling, not a runtime dependency shipped with the app. The app itself uses Node's built-in HTTPS and cryptography modules.

If a developer-app upload over Homey's cloud relay fails with HTTP 400 and `Unexpected end of form`, connect to the Homey's LAN or its VPN and retry using `npm run homey -- app install --discovery-strategies local`. A buffered upload also failed over the relay during initial installation testing. This is an installation connection issue; disabling TLS verification is not a remedy.

## Repair, account storage and privacy

If credentials change, use the device's **Repair** flow to sign in again. Repair verifies that the selected aircon belongs to the newly authenticated account before rebinding it. Other devices retain their own account references.

Plaintext passwords are hashed immediately using the digest required by TCL's protocol. The app persists the account email and **password-equivalent MD5 digest** in private Homey app settings so it can reconnect after restart; this is sensitive authentication material, not password encryption. Homey backup and administrator access must be treated accordingly. Cloud tokens remain in memory. Device pairing lists contain only names, device IDs and opaque account references, not passwords or digests.

Cancelled pairing discards unpersisted credentials. Removing the last device using an account removes that account's saved credentials. TLS certificate and hostname verification remain enabled. Never attach Homey backups, account settings, device exports, passwords, password digests or cloud tokens to public issues.

## Development and validation

The tests use synthetic fixtures and a narrow mocked Homey SDK adapter; they never log into a real account or operate an aircon. Coverage includes AWS signatures independently checked against botocore, full TCL authentication/discovery/read/write payloads, token renewal, serialized shared sessions, mixed-account pairing, repair, offline states, lifecycle cleanup and reported-state command confirmation.

The protocol was ported from the [MIAC Ignition TCL driver](https://github.com/edenhome/miac-tcl-ignition-driver), whose real-device connection and reads were validated separately. Homey installation and app/driver startup were subsequently verified on Self-Hosted Server 13.5.5 using a direct VPN/LAN connection. On 16 December 2026, the user confirmed successful account discovery, device pairing and operation with version 0.1.1. Restart/reconnect, detailed write-confirmation behavior and a multi-device soak test remain to be checked explicitly.

This is a community project with no affiliation with TCL or Athom. Vendor cloud interfaces are undocumented and can change. MIT licensed; see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## App Store publication

Store display name: **TCL Home Aircon**. The stable app ID remains com.miac.tclhome, preserving existing installations and devices. Version 0.1.3 includes the plain-text store listing in README.txt and store artwork. The submission is awaiting Athom certification, with automatic publication enabled after approval. Developer: Soeren Holm. See PRIVACY.md for credential handling and ASSETS.md for image attribution.
