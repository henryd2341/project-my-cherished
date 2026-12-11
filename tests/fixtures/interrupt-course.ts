import type { Page } from '@playwright/test'

// Leave a real, partially completed schedule to retry or restore.
export async function interruptSecondCourse(page: Page) {
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add
    let course = 0
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name === 'history' && args[0].kind === 'course' && ++course === 2) {
        IDBObjectStore.prototype.add = add
        throw new DOMException('测试课程存档中断', 'QuotaExceededError')
      }
      return add.apply(this, args)
    }
  })
}
