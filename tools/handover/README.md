# Developer release

Use [source.py](../../docs/source-handoff.md) on its own to share only the reviewed Git source. The complete release also requires Node 26, the locked project dependencies, Python 3.11+ with [openpyxl](../onboarding/requirements.txt) and a clean checkout. Prepare and test the [Android demo](../../docs/native-build.md), the [local demo PWA](../../docs/web.md) in dist and the [desktop guide](../guide/README.md) first. Confirm the APK signature and the guide links before packaging.

```bat
cd /d "C:\path\to\awtad-academy"
python -B -m unittest -v tools.handover.test_source tools.handover.test_bundle
cd /d "C:\path\to\awtad-academy"
python -B tools\handover\source.py
cd /d "C:\path\to\awtad-academy"
python -B tools\handover\bundle.py
cd /d "C:\path\to\awtad-academy"
python -B tools\handover\bundle.py --verify
```

The commands use artifacts/handover followed by the first 12 characters of HEAD. Awtad-handover.zip is a demo and source bundle with synthetic data and no secrets, so you can share it privately or attach it to a GitHub release. Always share its .sha256 file with it, and check that the SHA-256 of the received ZIP matches. After extraction, open guide/index.html offline. Keep the APK, its checksum and the PC ZIP next to the illustrated page. The bundle verifies the online guide before substituting a local edition that needs no web server. Serve only dist/ for a standalone demo PWA.

Verification rebuilds the source ZIP from HEAD, checks the PWA inventory and release, reproduces the guide and offline ZIP in temporary storage, and regenerates both Excel files from the project’s synthetic example and blank template. It compares the entire release and checksum without repairing them. Use the same checkout, build inputs and tool versions.

Keep both local build records in artifacts. They stay outside the shared downloads.

- The [web build](../../docs/web.md#local-demo) writes `Awtad-web.provenance.json` when it replaces the main dist folder. Both assembly and verification check demo mode, release ID, every packaged file and the exact checkout bytes of the [web inputs](../web/inputs.json) against the reviewed source. After changing an app or web input, rebuild the demo and desktop guide. Documentation and tests alone do not require a new web build. Isolated builds keep their own record next to their dist folder.
- The signed APK marker and `Awtad-demo.apk.provenance.json` must match the current Android inputs, demo mode and APK checksum. Signing and testing a disconnected Android build remain part of the Android release process. The APK inventory recognizes only the exact public Expo Updates 29.0.20 root certificate and two AndroidX SQLite 2.4.0 version labels that share file patterns with private data. Review the upstream files and their recorded sizes and hashes in `bundle.py` after dependency changes. The source ZIP does not include these generated files.
