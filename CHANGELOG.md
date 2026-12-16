# Changelog

## 0.1.1

- Normalize secure MQTT endpoint transport hints to the AWS IoT HTTPS data API. Accept validated AWS hostnames with port 8883 and secure `mqtts`, `ssl`, or `wss` endpoint forms, while retaining HTTPS for all requests.
- Preserve account-region and AWS hostname restrictions, reject userinfo and unsupported ports, and distinguish invalid addresses, unsupported transports and region mismatches in error messages.
- Add discovery/read regression tests for the supported endpoint forms and tests that normalization still rejects untrusted endpoints. All 29 automated tests pass.

## 0.1.0

- Initial Homey Pro app with TCL account discovery, selection of multiple aircons, shared cloud sessions, repair and reported-state power/setpoint confirmation.
- App installation and startup verified on Homey Self-Hosted Server 13.5.5.
