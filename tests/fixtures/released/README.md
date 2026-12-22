# Desktop compatibility fixtures

The public source history starts at 1.17.0. These are the earlier desktop modules used in the upgrade and rollback checks. No older Git checkout is needed.

- 1.9.0, 1.11.0 and 1.12.0 each read the new download, including the unpacked archive.
- The 1.11.0 bridge, deck and preset code reopen the files that must survive a rollback.
- 1.12.0 also provides the previous two-store profile format and the studio used to check settings compatibility.

`files.json` lists the source version and SHA-256 for each file. Identical copies share the first version's file. Only the modules needed by these tests are included. The loader reconstructs them in a temporary folder and checks every file before use. They are test data, outside the packaged runtime.

Keep existing versions fixed. For a new compatibility case, add the required files from the released source, retain LF line endings and record their hashes under the new version. Run the compatibility tests and the package check on a clean checkout.
