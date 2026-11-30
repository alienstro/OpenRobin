// electron-builder afterSign hook. Without a signing identity, the Mac build has no valid
// signature, and Apple Silicon refuses to start it. This gives it an ad-hoc signature.
// A real build (CSC_LINK set) is already signed by electron-builder: the hook does nothing.
const { execFileSync } = require('node:child_process')
const { join } = require('node:path')

exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== 'darwin' || process.env.CSC_LINK) return
  const app = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  const entitlements = join(context.packager.projectDir, 'build/entitlements.mac.plist')
  console.log(`  • ad-hoc signing (unsigned build)  file=${app}`)
  execFileSync(
    'codesign',
    ['--force', '--deep', '--sign', '-', '--entitlements', entitlements, app],
    { stdio: 'inherit' }
  )
}
