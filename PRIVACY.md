# Data used by TCL Home Aircon

This independent community app connects your Homey to the TCL Home cloud. It sends authentication requests, device status requests and your requested power and temperature commands to TCL's services and their AWS infrastructure. Internet access and a TCL Home account are required.

The app stores your account email and a password-equivalent MD5 digest in Homey's app settings. The digest is required by TCL's authentication protocol and must be treated as a credential; hashing does not encrypt it. Temporary cloud tokens stay in memory. Devices store their identifiers and an opaque account reference. Account credentials are removed from app settings when the last device using that account is removed.

The app does not send analytics or account credentials to its developer. Homey itself and TCL operate their own services and data practices. When reporting an issue, do not include passwords, password digests, tokens, account exports or unredacted logs.
