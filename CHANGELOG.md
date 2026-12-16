# Changelog

## 0.1.3

- Set the app developer name to Soeren Holm.

## 0.1.2

- Prepare the first Homey App Store submission as TCL Home Aircon.
- Add store listing, product artwork, support link and contributor credit.
- Preserve the app ID and existing pairing data.

## 0.1.1

- Normalize secure MQTT endpoint transport hints to the AWS IoT HTTPS data API. Accept validated AWS hostnames with port 8883 and secure `mqtts`, `ssl`, or `wss` endpoint forms, while retaining HTTPS for all requests.
- Preserve account-region and AWS hostname restrictions, reject userinfo and unsupported ports, and distinguish invalid addresses, unsupported transports and region mismatches in error messages.
- Add discovery/read regression tests for the supported endpoint forms and tests that normalization still rejects untrusted endpoints. All 29 automated tests pass.
- Installed on Self-Hosted Server 13.5.5; the user confirmed successful aircon discovery, pairing and operation after the update.

## 0.1.0

- Initial Homey Pro app with TCL account discovery, selection of multiple aircons, shared cloud sessions, repair and reported-state power/setpoint confirmation.
- App installation and startup verified on Homey Self-Hosted Server 13.5.5.
