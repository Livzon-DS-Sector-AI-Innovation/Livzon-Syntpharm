'use client'

import { Result } from 'antd'

export default function RetiredFeatureNotice() {
  return (
    <Result
      status="info"
      title="该功能已停用"
      subTitle="培训业务请使用 eGMP TMS"
    />
  )
}
