// Orca's author typings (`orca plugin types`, in `.orca/types`) are not vendored, so the module the
// protocol augments is declared here. With them present the two declarations merge.
declare module 'orca' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface
  interface PluginRequests {}
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface
  interface PluginPanelEvents {}
}
