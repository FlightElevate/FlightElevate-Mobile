const fs = require('fs');
const path = require('path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

/**
 * What Android's own backup keeps: the app's settings, as before, plus My Documents.
 * Everything not listed is left out, so map downloads don't use up the 25 MB an app gets in the
 * cloud. This replaces the rules expo-secure-store would add (configureAndroidBackup: false in
 * app.json) and keeps its one exclusion: the login token can't be restored on another phone.
 * The folder name is ROOT in src/modules/documents/store.ts.
 */
const RULES = `<include domain="sharedpref" path="."/>
    <exclude domain="sharedpref" path="SecureStore"/>
    <include domain="file" path="personal-documents"/>`;

const FILES = {
  // Android 11 and lower
  'app_backup_rules.xml': `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
    ${RULES}
</full-backup-content>
`,
  // Android 12 and higher
  'app_data_extraction_rules.xml': `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    ${RULES}
  </cloud-backup>
  <device-transfer>
    ${RULES}
  </device-transfer>
</data-extraction-rules>
`,
};

module.exports = function withAndroidBackup(config) {
  config = withDangerousMod(config, [
    'android',
    (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      fs.mkdirSync(dir, { recursive: true });
      for (const [name, xml] of Object.entries(FILES)) fs.writeFileSync(path.join(dir, name), xml);
      return c;
    },
  ]);
  return withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.$['android:allowBackup'] = 'true';
    app.$['android:fullBackupContent'] = '@xml/app_backup_rules';
    app.$['android:dataExtractionRules'] = '@xml/app_data_extraction_rules';
    return c;
  });
};
