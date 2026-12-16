"use client"

import { useCallback, useEffect, useState } from "react"
import { PM_ROLE_DEFINITIONS, getPMRoleLabel, type PMRole } from "@/lib/pm-roles"

interface AdminUser {
  managerId: string
  email: string
  roles: PMRole[]
  isActive: boolean
  tokenVersion: number
  lastLoginAt: string
  createdAt: string
  updatedAt: string
}

function formatDate(iso: string): string {
  if (!iso) return "Never"
  const d = new Date(iso)
  if (isNaN(d.getTime())) return iso
  return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
}

export default function UsersClient({ currentManagerId }: { currentManagerId: string }) {
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")

  // Create form state
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [selectedRoles, setSelectedRoles] = useState<PMRole[]>(["order_status_manager"])
  const [isActive, setIsActive] = useState(true)
  const [creating, setCreating] = useState(false)

  // Edit modal state
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null)
  const [editRoles, setEditRoles] = useState<PMRole[]>([])
  const [editActive, setEditActive] = useState(true)
  const [editPassword, setEditPassword] = useState("")
  const [savingEdit, setSavingEdit] = useState(false)

  const fetchUsers = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const res = await fetch("/api/product-manager/users")
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Failed to load users.")
      setUsers(data.users || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load users.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchUsers()
  }, [fetchUsers])

  const toggleRoleInList = (
    role: PMRole,
    current: PMRole[],
    setter: (next: PMRole[]) => void
  ) => {
    if (role === "super_admin") {
      setter(current.includes("super_admin") ? [] : ["super_admin"])
      return
    }
    const withoutSuper = current.filter((r) => r !== "super_admin")
    if (withoutSuper.includes(role)) {
      setter(withoutSuper.filter((r) => r !== role))
    } else {
      setter([...withoutSuper, role])
    }
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (creating) return
    setError("")
    setSuccess("")

    if (!email.trim()) {
      setError("Email is required.")
      return
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.")
      return
    }
    if (selectedRoles.length === 0) {
      setError("Please select at least one role.")
      return
    }

    setCreating(true)
    try {
      const res = await fetch("/api/product-manager/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
          roles: selectedRoles,
          isActive,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Failed to create user.")
      setSuccess(`Created account for ${data.user.email}.`)
      setEmail("")
      setPassword("")
      setSelectedRoles(["order_status_manager"])
      setIsActive(true)
      await fetchUsers()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create user.")
    } finally {
      setCreating(false)
    }
  }

  const openEditModal = (user: AdminUser) => {
    setEditingUser(user)
    setEditRoles(user.roles)
    setEditActive(user.isActive)
    setEditPassword("")
    setError("")
    setSuccess("")
  }

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingUser || savingEdit) return
    if (editRoles.length === 0) {
      setError("Select at least one role.")
      return
    }
    if (editPassword && editPassword.length < 8) {
      setError("New password must be at least 8 characters.")
      return
    }

    setSavingEdit(true)
    setError("")
    setSuccess("")
    try {
      const payload: {
        roles: PMRole[]
        isActive: boolean
        password?: string
      } = {
        roles: editRoles,
        isActive: editActive,
      }
      if (editPassword.trim()) {
        payload.password = editPassword.trim()
      }

      const res = await fetch(`/api/product-manager/users/${editingUser.managerId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Failed to update user.")
      setSuccess(`Updated ${editingUser.email}.`)
      setEditingUser(null)
      await fetchUsers()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user.")
    } finally {
      setSavingEdit(false)
    }
  }

  return (
    <div>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 800, color: "#17191C", margin: "0 0 6px" }}>
          Admin Users & Role Permissions
        </h1>
        <p style={{ fontSize: 13.5, color: "#6B7280", margin: 0 }}>
          Create staff accounts and assign a single role or multiple roles (Order Status, Returns & Cancellations, Refunds, Catalog).
        </p>
      </div>

      {error && (
        <div
          style={{
            padding: "12px 16px",
            background: "#FEF2F2",
            border: "1px solid #FCA5A5",
            borderRadius: 8,
            color: "#DC2626",
            fontSize: 13.5,
            fontWeight: 600,
            marginBottom: 20,
          }}
        >
          {error}
        </div>
      )}

      {success && (
        <div
          style={{
            padding: "12px 16px",
            background: "#ECFDF5",
            border: "1px solid #A7F3D0",
            borderRadius: 8,
            color: "#065F46",
            fontSize: 13.5,
            fontWeight: 600,
            marginBottom: 20,
          }}
        >
          ✓ {success}
        </div>
      )}

      {/* Create New User Card */}
      <form onSubmit={handleCreate} className="pm-card" style={{ padding: 24, marginBottom: 28 }}>
        <h2 style={{ fontSize: 16, fontWeight: 800, color: "#17191C", margin: "0 0 18px" }}>
          Create New Staff / Admin Account
        </h2>

        <div className="pm-2col" style={{ marginBottom: 16 }}>
          <div className="pm-field-group" style={{ marginBottom: 0 }}>
            <label className="pm-label">Email Address *</label>
            <input
              type="email"
              className="pm-input"
              placeholder="staff@claspo.store"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="pm-field-group" style={{ marginBottom: 0 }}>
            <label className="pm-label">Password (min 8 chars) *</label>
            <input
              type="password"
              className="pm-input"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              required
            />
          </div>
        </div>

        <div style={{ marginBottom: 18 }}>
          <label className="pm-label" style={{ marginBottom: 10 }}>
            Assign Role(s) * <span style={{ color: "#6B7280", fontWeight: 500, textTransform: "none" }}>(Select one or multiple)</span>
          </label>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: 10,
            }}
          >
            {PM_ROLE_DEFINITIONS.map((roleDef) => {
              const checked = selectedRoles.includes(roleDef.id)
              return (
                <label
                  key={roleDef.id}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 10,
                    padding: "12px 14px",
                    borderRadius: 10,
                    border: checked ? "1.5px solid #F36B12" : "1px solid #E5E7EB",
                    background: checked ? "#FFF7ED" : "#FFFFFF",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRoleInList(roleDef.id, selectedRoles, setSelectedRoles)}
                    style={{ marginTop: 3, accentColor: "#F36B12" }}
                  />
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: "#17191C" }}>
                      {roleDef.label}
                    </div>
                    <div style={{ fontSize: 12, color: "#6B7280", marginTop: 2, lineHeight: 1.4 }}>
                      {roleDef.description}
                    </div>
                  </div>
                </label>
              )
            })}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 600, color: "#374151", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              style={{ accentColor: "#F36B12" }}
            />
            Account Active immediately
          </label>

          <button type="submit" disabled={creating} className="pm-btn pm-btn-primary">
            {creating ? "Creating Account…" : "+ Create User Account"}
          </button>
        </div>
      </form>

      {/* Existing Users List */}
      <div className="pm-card" style={{ padding: 24 }}>
        <h2 style={{ fontSize: 16, fontWeight: 800, color: "#17191C", margin: "0 0 16px" }}>
          Existing Portal Accounts ({users.length})
        </h2>

        {loading ? (
          <p style={{ color: "#6B7280", fontSize: 14 }}>Loading accounts…</p>
        ) : users.length === 0 ? (
          <p style={{ color: "#6B7280", fontSize: 14 }}>No portal accounts found.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #E5E7EB", textAlign: "left", color: "#6B7280", fontSize: 12 }}>
                  <th style={{ padding: "10px 12px" }}>Email</th>
                  <th style={{ padding: "10px 12px" }}>Assigned Roles</th>
                  <th style={{ padding: "10px 12px" }}>Status</th>
                  <th style={{ padding: "10px 12px" }}>Last Login</th>
                  <th style={{ padding: "10px 12px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const isSelf = u.managerId === currentManagerId
                  return (
                    <tr key={u.managerId} style={{ borderBottom: "1px solid #F3F4F6" }}>
                      <td style={{ padding: "12px", fontWeight: 700, color: "#17191C" }}>
                        {u.email}
                        {isSelf && (
                          <span
                            style={{
                              marginLeft: 8,
                              fontSize: 11,
                              padding: "2px 6px",
                              borderRadius: 6,
                              background: "#F3F4F6",
                              color: "#4B5563",
                            }}
                          >
                            You
                          </span>
                        )}
                      </td>
                      <td style={{ padding: "12px" }}>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {u.roles.map((r) => (
                            <span
                              key={r}
                              style={{
                                fontSize: 11.5,
                                fontWeight: 700,
                                padding: "3px 9px",
                                borderRadius: 999,
                                background: r === "super_admin" ? "#FFF7ED" : "#EFF6FF",
                                color: r === "super_admin" ? "#C2410C" : "#1D4ED8",
                                border: r === "super_admin" ? "1px solid #FED7AA" : "1px solid #BFDBFE",
                              }}
                            >
                              {getPMRoleLabel(r)}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td style={{ padding: "12px" }}>
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            padding: "3px 9px",
                            borderRadius: 999,
                            background: u.isActive ? "#ECFDF5" : "#FEF2F2",
                            color: u.isActive ? "#059669" : "#DC2626",
                          }}
                        >
                          {u.isActive ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td style={{ padding: "12px", color: "#6B7280", fontSize: 12.5 }}>
                        {formatDate(u.lastLoginAt)}
                      </td>
                      <td style={{ padding: "12px", textAlign: "right" }}>
                        <button
                          type="button"
                          className="pm-btn pm-btn-secondary"
                          style={{ padding: "6px 12px", fontSize: 12.5 }}
                          onClick={() => openEditModal(u)}
                        >
                          Edit Roles / Status
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit User Modal */}
      {editingUser && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setEditingUser(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(17, 24, 39, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: 16,
          }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEdit}
            style={{
              background: "#FFFFFF",
              borderRadius: 14,
              maxWidth: 560,
              width: "100%",
              padding: 24,
              boxShadow: "0 20px 45px rgba(0,0,0,0.22)",
              maxHeight: "90vh",
              overflowY: "auto",
            }}
          >
            <h3 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 800, color: "#17191C" }}>
              Edit Access: {editingUser.email}
            </h3>
            <p style={{ margin: "0 0 18px", fontSize: 13, color: "#6B7280" }}>
              Assign a single role or multiple roles. Updating roles refreshes the user&apos;s session permissions immediately.
            </p>

            <div style={{ display: "grid", gap: 8, marginBottom: 16 }}>
              {PM_ROLE_DEFINITIONS.map((roleDef) => {
                const checked = editRoles.includes(roleDef.id)
                const isSelfSuper =
                  editingUser.managerId === currentManagerId && roleDef.id === "super_admin"
                return (
                  <label
                    key={roleDef.id}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 10,
                      padding: "10px 12px",
                      borderRadius: 8,
                      border: checked ? "1.5px solid #F36B12" : "1px solid #E5E7EB",
                      background: checked ? "#FFF7ED" : "#FFFFFF",
                      cursor: isSelfSuper ? "not-allowed" : "pointer",
                      opacity: isSelfSuper ? 0.75 : 1,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isSelfSuper}
                      onChange={() => toggleRoleInList(roleDef.id, editRoles, setEditRoles)}
                      style={{ marginTop: 3, accentColor: "#F36B12" }}
                    />
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "#17191C" }}>
                        {roleDef.label}
                      </div>
                      <div style={{ fontSize: 12, color: "#6B7280" }}>{roleDef.description}</div>
                    </div>
                  </label>
                )
              })}
            </div>

            <div className="pm-field-group">
              <label className="pm-label">Reset Password (optional)</label>
              <input
                type="password"
                className="pm-input"
                placeholder="Leave blank to keep existing password"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
              />
            </div>

            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 13.5,
                fontWeight: 600,
                color: "#374151",
                marginBottom: 20,
                cursor: editingUser.managerId === currentManagerId ? "not-allowed" : "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={editActive}
                disabled={editingUser.managerId === currentManagerId}
                onChange={(e) => setEditActive(e.target.checked)}
                style={{ accentColor: "#F36B12" }}
              />
              Account Active
            </label>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                className="pm-btn pm-btn-secondary"
                onClick={() => setEditingUser(null)}
              >
                Cancel
              </button>
              <button type="submit" disabled={savingEdit} className="pm-btn pm-btn-primary">
                {savingEdit ? "Saving…" : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
