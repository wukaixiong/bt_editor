<template>
  <router-view />
</template>

<style lang="scss">
html,
body {
  margin: 0px;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

#app {
  font-family: Avenir, Helvetica, Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-align: center;
  color: var(--ui-text-muted);
  height: 100%;
  overflow: hidden;
}

router-view {
  margin: 0px;
  width: 100%;
  height: 100%;
}

/* 应用窗口和弹窗保持扁平的直角外框，控件自身的圆角仍由各组件决定。 */
:global(.el-dialog),
:global(.el-message-box),
:global(.el-notification),
:global(.el-popper) {
  border-radius: 0 !important;
}
</style>
