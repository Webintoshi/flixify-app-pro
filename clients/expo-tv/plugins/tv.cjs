const { withAndroidManifest, withAndroidStyles, withDangerousMod, withGradleProperties } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');
module.exports = function tv(config) {
  config = withGradleProperties(config, config => {
    const key = 'expo.useLegacyPackaging';
    config.modResults = config.modResults.filter(entry => entry.type !== 'property' || entry.key !== key);
    // Extract the selected ABI's libraries at install time so SoLoader can use the app's native library directory.
    config.modResults.push({ type: 'property', key, value: 'true' });
    return config;
  });
  config = withAndroidStyles(config, config => {
    for (const style of config.modResults.resources.style) {
      const name = style.$.name;
      if (!['AppTheme', 'Theme.App.SplashScreen'].includes(name)) continue;
      style.item = (style.item ?? []).filter(item => item.$.name !== 'android:windowBackground');
      style.item.push({ $: { name: 'android:windowBackground' }, _: '#090a0e' });
    }
    return config;
  });
  config = withAndroidManifest(config, config => {
    const manifest = config.modResults.manifest;
    manifest['uses-feature'] = [
      ...(manifest['uses-feature'] || []).filter(f => !['android.software.leanback','android.hardware.touchscreen'].includes(f.$['android:name'])),
      {$: {'android:name': 'android.software.leanback', 'android:required': 'true'}},
      {$: {'android:name': 'android.hardware.touchscreen', 'android:required': 'false'}}
    ];
    const app = manifest.application[0];
    Object.assign(app.$, {'android:banner': '@drawable/tv_banner', 'android:networkSecurityConfig': '@xml/flixify_network'});
    const main = app.activity.find(a => a.$['android:name'].endsWith('MainActivity'));
    const launcher = main['intent-filter'].find(f => f.action?.some(a => a.$['android:name'] === 'android.intent.action.MAIN'));
    for (const name of ['android.intent.category.DEFAULT', 'android.intent.category.LEANBACK_LAUNCHER']) {
      if (!launcher.category.some(category => category.$['android:name'] === name)) {
        launcher.category.push({$: {'android:name': name}});
      }
    }
    return config;
  });
  return withDangerousMod(config, ['android', async config => {
    const res = path.join(config.modRequest.platformProjectRoot,'app/src/main/res');
    await fs.mkdir(path.join(res,'xml'), {recursive:true});
    await fs.mkdir(path.join(res,'drawable-nodpi'), {recursive:true});
    await fs.copyFile(path.join(config.modRequest.projectRoot,'assets/tv_banner.png'), path.join(res,'drawable-nodpi/tv_banner.png'));
    await fs.writeFile(path.join(res,'xml/flixify_network.xml'), '<network-security-config><base-config cleartextTrafficPermitted="false"/><domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">tv.flixify.vip</domain></domain-config></network-security-config>');
    return config;
  }]);
};
