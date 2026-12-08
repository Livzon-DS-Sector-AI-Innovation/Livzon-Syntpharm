# 人员展示与人员/部门选择用法示例

规则见 [`frontend/AGENTS.md`](../frontend/AGENTS.md)「公共组件与共享 Hook」。

## 1. 人员展示（人名左侧必须带头像）

使用 `frontend/src/components/common/UserAvatar.tsx`：

- `UserLabel`：头像 + 姓名 + 可选次级文案（部门 / 账号），用于表格列、列表项、详情页、审批记录等。
- `UserAvatar`：纯头像，用于已选标签、紧凑头部等只需要头像的位置。
- 头像地址优先 `avatar_thumb`，其次 `avatar_url`；为空或加载失败时自动按姓名确定性着色并显示姓名首字。

```tsx
import { UserAvatar, UserLabel } from '@/components/common/UserAvatar'

// 表格列 / 详情页 / 列表项（默认 avatarSize=28）
<UserLabel name={record.owner_name} src={record.owner_avatar_thumb ?? record.owner_avatar_url} />

// 带部门/职务次级文案
<UserLabel
  name={record.owner_name}
  src={record.owner_avatar_thumb}
  secondary={record.department_name}
  avatarSize={24}
/>

// 仅需纯头像
<UserAvatar name={user.name} src={user.avatar_thumb ?? user.avatar_url} size={24} />
```

## 2. 人员与部门选择

组件特性：
- `PersonSelect`（`components/common/PersonSelect.tsx`）：展开即取首批（50 条/页）、300ms 防抖的服务端姓名搜索、请求序号防竞态、滚动续载、选项「头像 + 姓名 + 部门 · 职务」、已选标签小头像。数据源为 `identity.users` 启用账号（`identity/users/lookup`），返回值是 `identity.users.id`。
- `DepartmentTreeSelect`（`components/common/DepartmentTreeSelect.tsx`）：下拉内顶部搜索框 + **始终全展开**的组织树（无折叠），任意层级（公司 / 一级 / 二级）可选，输入即过滤并自动展开命中路径，行内显示完整层级路径。数据源为 HR 组织树（`/api/v1/hr/directory/departments`），返回值是 `hr.departments.id`（历史表按名称存储时传 `valueField="name"`）。

```tsx
import PersonSelect, { PersonMultiSelect } from '@/components/common/PersonSelect'
import DepartmentTreeSelect from '@/components/common/DepartmentTreeSelect'

// 单选人员
<PersonSelect placeholder="搜索姓名选择人员" label={personNameFallback} />

// 多选人员
<PersonMultiSelect placeholder="搜索姓名选择人员，可多选" labels={personNameFallbacks} />

// 部门（任意层级可选）
<DepartmentTreeSelect placeholder="选择部门" label={departmentNameFallback} />

// 历史表以部门名称为业务键的字段
<DepartmentTreeSelect valueField="name" placeholder="选择部门" label={departmentNameFallback} />
```
