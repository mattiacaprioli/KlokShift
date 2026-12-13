export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      absence_hour_credits: {
        Row: {
          absence_id: string
          created_by: string | null
          date: string
          minutes: number
          updated_at: string
        }
        Insert: {
          absence_id: string
          created_by?: string | null
          date: string
          minutes: number
          updated_at?: string
        }
        Update: {
          absence_id?: string
          created_by?: string | null
          date?: string
          minutes?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "absence_hour_credits_absence_id_fkey"
            columns: ["absence_id"]
            isOneToOne: false
            referencedRelation: "staff_absences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "absence_hour_credits_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      account_file_cleanup: {
        Row: {
          attempts: number
          bucket_id: string
          created_at: string
          id: string
          last_error_code: string | null
          object_name: string
          updated_at: string
          user_id: string
        }
        Insert: {
          attempts?: number
          bucket_id: string
          created_at?: string
          id?: string
          last_error_code?: string | null
          object_name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          attempts?: number
          bucket_id?: string
          created_at?: string
          id?: string
          last_error_code?: string | null
          object_name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ai_conversations: {
        Row: {
          created_at: string
          id: string
          last_message_at: string
          title: string | null
          user_id: string
          venue_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          last_message_at?: string
          title?: string | null
          user_id: string
          venue_id: string
        }
        Update: {
          created_at?: string
          id?: string
          last_message_at?: string
          title?: string | null
          user_id?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_conversations_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string
          id: string
          proposal: Json | null
          role: string
          status: string
        }
        Insert: {
          content: string
          conversation_id: string
          created_at?: string
          id?: string
          proposal?: Json | null
          role: string
          status?: string
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          proposal?: Json | null
          role?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "ai_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_proposals: {
        Row: {
          applied: Json | null
          conversation_id: string | null
          created_at: string
          created_by: string | null
          created_shifts: Json | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          payload: Json
          source: string
          status: string
          venue_id: string
          version: number
          week_start: string
        }
        Insert: {
          applied?: Json | null
          conversation_id?: string | null
          created_at?: string
          created_by?: string | null
          created_shifts?: Json | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          payload: Json
          source?: string
          status?: string
          venue_id: string
          version: number
          week_start: string
        }
        Update: {
          applied?: Json | null
          conversation_id?: string | null
          created_at?: string
          created_by?: string | null
          created_shifts?: Json | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          payload?: Json
          source?: string
          status?: string
          venue_id?: string
          version?: number
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_proposals_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "ai_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_proposals_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      archive_reminders: {
        Row: {
          archive_until: string
          created_at: string
          email: string
          email_attempts: number
          emailed_at: string | null
          id: string
          kind: string
          last_error_code: string | null
          user_id: string
          workspace_id: string
          workspace_name: string
        }
        Insert: {
          archive_until: string
          created_at?: string
          email: string
          email_attempts?: number
          emailed_at?: string | null
          id?: string
          kind: string
          last_error_code?: string | null
          user_id: string
          workspace_id: string
          workspace_name: string
        }
        Update: {
          archive_until?: string
          created_at?: string
          email?: string
          email_attempts?: number
          emailed_at?: string | null
          id?: string
          kind?: string
          last_error_code?: string | null
          user_id?: string
          workspace_id?: string
          workspace_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "archive_reminders_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_checkouts: {
        Row: {
          billing_interval: string
          completed_at: string | null
          created_at: string
          environment: string
          extra_venues: number
          id: string
          plan: string
          provider_transaction_id: string | null
          requested_by: string
          status: string
          subscription_id: string | null
          workspace_id: string
        }
        Insert: {
          billing_interval: string
          completed_at?: string | null
          created_at?: string
          environment: string
          extra_venues: number
          id?: string
          plan: string
          provider_transaction_id?: string | null
          requested_by: string
          status?: string
          subscription_id?: string | null
          workspace_id: string
        }
        Update: {
          billing_interval?: string
          completed_at?: string | null
          created_at?: string
          environment?: string
          extra_venues?: number
          id?: string
          plan?: string
          provider_transaction_id?: string | null
          requested_by?: string
          status?: string
          subscription_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_checkouts_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "billing_subscriptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_checkouts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_scheduled_changes: {
        Row: {
          alert_email_attempts: number
          alert_emailed_at: string | null
          alert_kind: string | null
          applied_at: string | null
          attempts: number
          close_reason: string | null
          closed_at: string | null
          closed_by: string | null
          confirmed_at: string | null
          created_at: string
          currency: string
          effective_at: string
          environment: string
          from_interval: string
          from_items: Json
          id: string
          last_error_code: string | null
          next_attempt_at: string
          reminder_email_attempts: number
          reminder_emailed_at: string | null
          reminder_notified_at: string | null
          renewal_cents: number
          requested_by: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          subscription_id: string
          target_extra_venues: number
          target_interval: string
          target_items: Json
          target_plan: string
          workspace_id: string
        }
        Insert: {
          alert_email_attempts?: number
          alert_emailed_at?: string | null
          alert_kind?: string | null
          applied_at?: string | null
          attempts?: number
          close_reason?: string | null
          closed_at?: string | null
          closed_by?: string | null
          confirmed_at?: string | null
          created_at?: string
          currency: string
          effective_at: string
          environment: string
          from_interval: string
          from_items: Json
          id?: string
          last_error_code?: string | null
          next_attempt_at?: string
          reminder_email_attempts?: number
          reminder_emailed_at?: string | null
          reminder_notified_at?: string | null
          renewal_cents: number
          requested_by: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          subscription_id: string
          target_extra_venues: number
          target_interval: string
          target_items: Json
          target_plan: string
          workspace_id: string
        }
        Update: {
          alert_email_attempts?: number
          alert_emailed_at?: string | null
          alert_kind?: string | null
          applied_at?: string | null
          attempts?: number
          close_reason?: string | null
          closed_at?: string | null
          closed_by?: string | null
          confirmed_at?: string | null
          created_at?: string
          currency?: string
          effective_at?: string
          environment?: string
          from_interval?: string
          from_items?: Json
          id?: string
          last_error_code?: string | null
          next_attempt_at?: string
          reminder_email_attempts?: number
          reminder_emailed_at?: string | null
          reminder_notified_at?: string | null
          renewal_cents?: number
          requested_by?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          subscription_id?: string
          target_extra_venues?: number
          target_interval?: string
          target_items?: Json
          target_plan?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_scheduled_changes_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "billing_subscriptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_scheduled_changes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_subscriptions: {
        Row: {
          billing_interval: string
          canceled_at: string | null
          created_at: string
          current_period_ends_at: string | null
          current_period_starts_at: string | null
          environment: string
          extra_venues: number
          id: string
          last_event_at: string
          last_event_id: string
          past_due_since: string | null
          paused_at: string | null
          plan: string
          provider_customer_id: string
          provider_subscription_id: string
          refunded_until: string | null
          scheduled_change_action: string | null
          scheduled_change_at: string | null
          status: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          billing_interval: string
          canceled_at?: string | null
          created_at?: string
          current_period_ends_at?: string | null
          current_period_starts_at?: string | null
          environment: string
          extra_venues: number
          id?: string
          last_event_at: string
          last_event_id: string
          past_due_since?: string | null
          paused_at?: string | null
          plan: string
          provider_customer_id: string
          provider_subscription_id: string
          refunded_until?: string | null
          scheduled_change_action?: string | null
          scheduled_change_at?: string | null
          status: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          billing_interval?: string
          canceled_at?: string | null
          created_at?: string
          current_period_ends_at?: string | null
          current_period_starts_at?: string | null
          environment?: string
          extra_venues?: number
          id?: string
          last_event_at?: string
          last_event_id?: string
          past_due_since?: string | null
          paused_at?: string | null
          plan?: string
          provider_customer_id?: string
          provider_subscription_id?: string
          refunded_until?: string | null
          scheduled_change_action?: string | null
          scheduled_change_at?: string | null
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_subscriptions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          created_at: string
          id: string
          last_message_at: string | null
          shift_id: string | null
          user_a: string
          user_a_delivered_at: string | null
          user_b: string
          user_b_delivered_at: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          last_message_at?: string | null
          shift_id?: string | null
          user_a: string
          user_a_delivered_at?: string | null
          user_b: string
          user_b_delivered_at?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          last_message_at?: string | null
          shift_id?: string | null
          user_a?: string
          user_a_delivered_at?: string | null
          user_b?: string
          user_b_delivered_at?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_user_a_fkey"
            columns: ["user_a"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_user_b_fkey"
            columns: ["user_b"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      member_hr: {
        Row: {
          contract_hours: number | null
          contract_period: string | null
          matricola: string | null
          member_id: string
          note: string | null
          updated_at: string
        }
        Insert: {
          contract_hours?: number | null
          contract_period?: string | null
          matricola?: string | null
          member_id: string
          note?: string | null
          updated_at?: string
        }
        Update: {
          contract_hours?: number | null
          contract_period?: string | null
          matricola?: string | null
          member_id?: string
          note?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_hr_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: true
            referencedRelation: "workspace_members"
            referencedColumns: ["id"]
          },
        ]
      }
      member_invites: {
        Row: {
          channel: string
          consumed_at: string | null
          created_at: string
          day_count: number
          day_started_at: string | null
          expires_at: string | null
          id: string
          last_sent_at: string | null
          member_id: string
          sent_count: number
          sent_to_email: string | null
          token_hash: string | null
        }
        Insert: {
          channel: string
          consumed_at?: string | null
          created_at?: string
          day_count?: number
          day_started_at?: string | null
          expires_at?: string | null
          id?: string
          last_sent_at?: string | null
          member_id: string
          sent_count?: number
          sent_to_email?: string | null
          token_hash?: string | null
        }
        Update: {
          channel?: string
          consumed_at?: string | null
          created_at?: string
          day_count?: number
          day_started_at?: string | null
          expires_at?: string | null
          id?: string
          last_sent_at?: string | null
          member_id?: string
          sent_count?: number
          sent_to_email?: string | null
          token_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "member_invites_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["id"]
          },
        ]
      }
      member_scope: {
        Row: {
          member_id: string
          venue_id: string
          workspace_id: string
        }
        Insert: {
          member_id: string
          venue_id: string
          workspace_id: string
        }
        Update: {
          member_id?: string
          venue_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_scope_member_id_workspace_id_fkey"
            columns: ["member_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "member_scope_venue_id_workspace_id_fkey"
            columns: ["venue_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      messages: {
        Row: {
          absence_id: string | null
          content: string
          conversation_id: string
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          kind: Database["public"]["Enums"]["message_kind"]
          read_at: string | null
          request_id: string | null
          sender_id: string
        }
        Insert: {
          absence_id?: string | null
          content: string
          conversation_id: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["message_kind"]
          read_at?: string | null
          request_id?: string | null
          sender_id: string
        }
        Update: {
          absence_id?: string | null
          content?: string
          conversation_id?: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["message_kind"]
          read_at?: string | null
          request_id?: string | null
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_absence_id_fkey"
            columns: ["absence_id"]
            isOneToOne: false
            referencedRelation: "staff_absences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "shift_change_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string
          created_at: string
          id: string
          person_id: string | null
          read_at: string | null
          related_id: string | null
          title: string
          type: Database["public"]["Enums"]["notification_type"]
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          person_id?: string | null
          read_at?: string | null
          related_id?: string | null
          title: string
          type: Database["public"]["Enums"]["notification_type"]
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          person_id?: string | null
          read_at?: string | null
          related_id?: string | null
          title?: string
          type?: Database["public"]["Enums"]["notification_type"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          birth_day: number | null
          birth_month: number | null
          city: string | null
          created_at: string
          deleted_at: string | null
          full_name: string | null
          id: string
          intro_seen: boolean
          notification_prefs: Json
          onboarding_complete: boolean
          phone: string | null
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          birth_day?: number | null
          birth_month?: number | null
          city?: string | null
          created_at?: string
          deleted_at?: string | null
          full_name?: string | null
          id: string
          intro_seen?: boolean
          notification_prefs?: Json
          onboarding_complete?: boolean
          phone?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          birth_day?: number | null
          birth_month?: number | null
          city?: string | null
          created_at?: string
          deleted_at?: string | null
          full_name?: string | null
          id?: string
          intro_seen?: boolean
          notification_prefs?: Json
          onboarding_complete?: boolean
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      push_tokens: {
        Row: {
          platform: string | null
          token: string
          updated_at: string
          user_id: string
        }
        Insert: {
          platform?: string | null
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          platform?: string | null
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_assignments: {
        Row: {
          attendance_auto_approved: boolean
          attendance_reviewed_at: string | null
          attendance_reviewed_by: string | null
          confirmed_at: string | null
          created_at: string
          decline_reason: string | null
          hours_source: string | null
          id: string
          role_id: string | null
          shift_id: string
          status: Database["public"]["Enums"]["assignment_status"]
          venue_id: string
          venue_member_id: string
          worked_hours: number | null
        }
        Insert: {
          attendance_auto_approved?: boolean
          attendance_reviewed_at?: string | null
          attendance_reviewed_by?: string | null
          confirmed_at?: string | null
          created_at?: string
          decline_reason?: string | null
          hours_source?: string | null
          id?: string
          role_id?: string | null
          shift_id: string
          status?: Database["public"]["Enums"]["assignment_status"]
          venue_id: string
          venue_member_id: string
          worked_hours?: number | null
        }
        Update: {
          attendance_auto_approved?: boolean
          attendance_reviewed_at?: string | null
          attendance_reviewed_by?: string | null
          confirmed_at?: string | null
          created_at?: string
          decline_reason?: string | null
          hours_source?: string | null
          id?: string
          role_id?: string | null
          shift_id?: string
          status?: Database["public"]["Enums"]["assignment_status"]
          venue_id?: string
          venue_member_id?: string
          worked_hours?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "shift_assignments_attendance_reviewed_by_fkey"
            columns: ["attendance_reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_assignments_role_id_venue_id_fkey"
            columns: ["role_id", "venue_id"]
            isOneToOne: false
            referencedRelation: "venue_roles"
            referencedColumns: ["id", "venue_id"]
          },
          {
            foreignKeyName: "shift_assignments_shift_id_venue_id_fkey"
            columns: ["shift_id", "venue_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id", "venue_id"]
          },
          {
            foreignKeyName: "shift_assignments_venue_member_id_venue_id_fkey"
            columns: ["venue_member_id", "venue_id"]
            isOneToOne: false
            referencedRelation: "venue_members"
            referencedColumns: ["id", "venue_id"]
          },
        ]
      }
      shift_change_requests: {
        Row: {
          assignment_id: string | null
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["change_request_kind"]
          proposed_end_time: string | null
          proposed_start_time: string | null
          reason: string
          requested_by: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          shift_date: string
          shift_id: string
          status: Database["public"]["Enums"]["change_request_status"]
        }
        Insert: {
          assignment_id?: string | null
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["change_request_kind"]
          proposed_end_time?: string | null
          proposed_start_time?: string | null
          reason: string
          requested_by: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          shift_date: string
          shift_id: string
          status?: Database["public"]["Enums"]["change_request_status"]
        }
        Update: {
          assignment_id?: string | null
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["change_request_kind"]
          proposed_end_time?: string | null
          proposed_start_time?: string | null
          reason?: string
          requested_by?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          shift_date?: string
          shift_id?: string
          status?: Database["public"]["Enums"]["change_request_status"]
        }
        Relationships: [
          {
            foreignKeyName: "shift_change_requests_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "shift_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_change_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_change_requests_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_change_requests_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_clock_breaks: {
        Row: {
          clock_record_id: string
          created_at: string
          ended_at: string | null
          id: string
          started_at: string
          venue_id: string
        }
        Insert: {
          clock_record_id: string
          created_at?: string
          ended_at?: string | null
          id?: string
          started_at: string
          venue_id: string
        }
        Update: {
          clock_record_id?: string
          created_at?: string
          ended_at?: string | null
          id?: string
          started_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_clock_breaks_clock_record_id_fkey"
            columns: ["clock_record_id"]
            isOneToOne: false
            referencedRelation: "shift_clock_records"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_clock_corrections: {
        Row: {
          clock_record_id: string
          corrected_break_minutes: number | null
          corrected_by: string
          corrected_in_at: string | null
          corrected_out_at: string | null
          created_at: string
          id: string
          reason: string | null
        }
        Insert: {
          clock_record_id: string
          corrected_break_minutes?: number | null
          corrected_by: string
          corrected_in_at?: string | null
          corrected_out_at?: string | null
          created_at?: string
          id?: string
          reason?: string | null
        }
        Update: {
          clock_record_id?: string
          corrected_break_minutes?: number | null
          corrected_by?: string
          corrected_in_at?: string | null
          corrected_out_at?: string | null
          created_at?: string
          id?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shift_clock_corrections_clock_record_id_fkey"
            columns: ["clock_record_id"]
            isOneToOne: false
            referencedRelation: "shift_clock_records"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_clock_corrections_corrected_by_fkey"
            columns: ["corrected_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_clock_records: {
        Row: {
          assignment_id: string | null
          break_clocked: boolean
          clock_in_at: string
          clock_out_at: string | null
          created_at: string
          id: string
          method: Database["public"]["Enums"]["clock_method"]
          note: string | null
          role_id: string | null
          shift_id: string | null
          venue_id: string
          venue_member_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        Insert: {
          assignment_id?: string | null
          break_clocked?: boolean
          clock_in_at: string
          clock_out_at?: string | null
          created_at?: string
          id?: string
          method: Database["public"]["Enums"]["clock_method"]
          note?: string | null
          role_id?: string | null
          shift_id?: string | null
          venue_id: string
          venue_member_id: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          assignment_id?: string | null
          break_clocked?: boolean
          clock_in_at?: string
          clock_out_at?: string | null
          created_at?: string
          id?: string
          method?: Database["public"]["Enums"]["clock_method"]
          note?: string | null
          role_id?: string | null
          shift_id?: string | null
          venue_id?: string
          venue_member_id?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shift_clock_records_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "shift_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_clock_records_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "venue_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_clock_records_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_role_requirements: {
        Row: {
          count: number
          created_at: string
          id: string
          role_id: string
          shift_id: string
          venue_id: string
        }
        Insert: {
          count?: number
          created_at?: string
          id?: string
          role_id: string
          shift_id: string
          venue_id: string
        }
        Update: {
          count?: number
          created_at?: string
          id?: string
          role_id?: string
          shift_id?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_role_requirements_role_id_venue_id_fkey"
            columns: ["role_id", "venue_id"]
            isOneToOne: false
            referencedRelation: "venue_roles"
            referencedColumns: ["id", "venue_id"]
          },
          {
            foreignKeyName: "shift_role_requirements_shift_id_venue_id_fkey"
            columns: ["shift_id", "venue_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id", "venue_id"]
          },
        ]
      }
      shift_templates: {
        Row: {
          break_minutes: number
          created_at: string
          description: string | null
          end_time: string
          id: string
          name: string
          require_confirmation: boolean
          role_targets: Json
          start_time: string
          updated_at: string
          venue_id: string
        }
        Insert: {
          break_minutes?: number
          created_at?: string
          description?: string | null
          end_time: string
          id?: string
          name: string
          require_confirmation?: boolean
          role_targets?: Json
          start_time: string
          updated_at?: string
          venue_id: string
        }
        Update: {
          break_minutes?: number
          created_at?: string
          description?: string | null
          end_time?: string
          id?: string
          name?: string
          require_confirmation?: boolean
          role_targets?: Json
          start_time?: string
          updated_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_templates_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          break_minutes: number
          break_paid: boolean
          created_at: string
          date: string
          description: string | null
          end_time: string
          id: string
          positions_filled: number
          positions_total: number
          published_at: string | null
          published_by: string | null
          recorded_at: string | null
          recorded_by: string | null
          require_confirmation: boolean
          start_time: string
          status: Database["public"]["Enums"]["shift_status"]
          title: string
          unplanned: boolean
          venue_id: string
        }
        Insert: {
          break_minutes?: number
          break_paid?: boolean
          created_at?: string
          date: string
          description?: string | null
          end_time: string
          id?: string
          positions_filled?: number
          positions_total?: number
          published_at?: string | null
          published_by?: string | null
          recorded_at?: string | null
          recorded_by?: string | null
          require_confirmation?: boolean
          start_time: string
          status?: Database["public"]["Enums"]["shift_status"]
          title: string
          unplanned?: boolean
          venue_id: string
        }
        Update: {
          break_minutes?: number
          break_paid?: boolean
          created_at?: string
          date?: string
          description?: string | null
          end_time?: string
          id?: string
          positions_filled?: number
          positions_total?: number
          published_at?: string | null
          published_by?: string | null
          recorded_at?: string | null
          recorded_by?: string | null
          require_confirmation?: boolean
          start_time?: string
          status?: Database["public"]["Enums"]["shift_status"]
          title?: string
          unplanned?: boolean
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shifts_published_by_fkey"
            columns: ["published_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_absences: {
        Row: {
          created_at: string
          end_date: string
          end_time: string | null
          id: string
          inps_protocol: string | null
          kind: Database["public"]["Enums"]["absence_kind"]
          member_id: string
          note: string | null
          requested_by: string | null
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          start_date: string
          start_time: string | null
          status: Database["public"]["Enums"]["absence_status"]
        }
        Insert: {
          created_at?: string
          end_date: string
          end_time?: string | null
          id?: string
          inps_protocol?: string | null
          kind: Database["public"]["Enums"]["absence_kind"]
          member_id: string
          note?: string | null
          requested_by?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          start_date: string
          start_time?: string | null
          status?: Database["public"]["Enums"]["absence_status"]
        }
        Update: {
          created_at?: string
          end_date?: string
          end_time?: string | null
          id?: string
          inps_protocol?: string | null
          kind?: Database["public"]["Enums"]["absence_kind"]
          member_id?: string
          note?: string | null
          requested_by?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          start_date?: string
          start_time?: string | null
          status?: Database["public"]["Enums"]["absence_status"]
        }
        Relationships: [
          {
            foreignKeyName: "staff_absences_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_absences_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_absences_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_documents: {
        Row: {
          created_at: string
          expires_at: string | null
          id: string
          member_id: string
          mime_type: string | null
          name: string
          size_bytes: number | null
          storage_path: string
          updated_at: string
          uploaded_by: string | null
        }
        Insert: {
          created_at?: string
          expires_at?: string | null
          id?: string
          member_id: string
          mime_type?: string | null
          name: string
          size_bytes?: number | null
          storage_path: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          id?: string
          member_id?: string
          mime_type?: string | null
          name?: string
          size_bytes?: number | null
          storage_path?: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_documents_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_closures: {
        Row: {
          created_at: string
          created_by: string | null
          end_date: string
          id: string
          reason: string | null
          repeat_yearly: boolean
          start_date: string
          venue_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          end_date: string
          id?: string
          reason?: string | null
          repeat_yearly?: boolean
          start_date: string
          venue_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          end_date?: string
          id?: string
          reason?: string | null
          repeat_yearly?: boolean
          start_date?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_closures_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venue_closures_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_member_roles: {
        Row: {
          created_at: string
          role_id: string
          venue_id: string
          venue_member_id: string
        }
        Insert: {
          created_at?: string
          role_id: string
          venue_id: string
          venue_member_id: string
        }
        Update: {
          created_at?: string
          role_id?: string
          venue_id?: string
          venue_member_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_member_roles_role_id_venue_id_fkey"
            columns: ["role_id", "venue_id"]
            isOneToOne: false
            referencedRelation: "venue_roles"
            referencedColumns: ["id", "venue_id"]
          },
          {
            foreignKeyName: "venue_member_roles_venue_member_id_venue_id_fkey"
            columns: ["venue_member_id", "venue_id"]
            isOneToOne: false
            referencedRelation: "venue_members"
            referencedColumns: ["id", "venue_id"]
          },
        ]
      }
      venue_members: {
        Row: {
          break_clocked: boolean | null
          clock_method: Database["public"]["Enums"]["clock_method"] | null
          clock_unplanned: boolean
          created_at: string
          employment_type: Database["public"]["Enums"]["employment_type"]
          id: string
          left_at: string | null
          member_id: string
          venue_id: string
          workspace_id: string
        }
        Insert: {
          break_clocked?: boolean | null
          clock_method?: Database["public"]["Enums"]["clock_method"] | null
          clock_unplanned?: boolean
          created_at?: string
          employment_type?: Database["public"]["Enums"]["employment_type"]
          id?: string
          left_at?: string | null
          member_id: string
          venue_id: string
          workspace_id: string
        }
        Update: {
          break_clocked?: boolean | null
          clock_method?: Database["public"]["Enums"]["clock_method"] | null
          clock_unplanned?: boolean
          created_at?: string
          employment_type?: Database["public"]["Enums"]["employment_type"]
          id?: string
          left_at?: string | null
          member_id?: string
          venue_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_members_member_id_workspace_id_fkey"
            columns: ["member_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "venue_members_venue_id_workspace_id_fkey"
            columns: ["venue_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      venue_roles: {
        Row: {
          archived_at: string | null
          created_at: string
          id: string
          name: string
          sort_order: number
          venue_id: string
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          id?: string
          name: string
          sort_order?: number
          venue_id: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          id?: string
          name?: string
          sort_order?: number
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_roles_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venues: {
        Row: {
          address: string | null
          break_clocked: boolean
          break_paid: boolean
          break_rule_after_minutes: number | null
          break_rule_minutes: number | null
          city: string | null
          clock_auto_approve: boolean
          clock_method: Database["public"]["Enums"]["clock_method"]
          closed_at: string | null
          created_at: string
          cuisine_type: string | null
          description: string | null
          id: string
          logo_url: string | null
          max_daily_minutes: number
          max_weekly_minutes: number
          min_rest_minutes: number
          name: string
          rest_days: number[]
          staff_sees_planning: boolean
          workspace_id: string
        }
        Insert: {
          address?: string | null
          break_clocked?: boolean
          break_paid?: boolean
          break_rule_after_minutes?: number | null
          break_rule_minutes?: number | null
          city?: string | null
          clock_auto_approve?: boolean
          clock_method?: Database["public"]["Enums"]["clock_method"]
          closed_at?: string | null
          created_at?: string
          cuisine_type?: string | null
          description?: string | null
          id?: string
          logo_url?: string | null
          max_daily_minutes?: number
          max_weekly_minutes?: number
          min_rest_minutes?: number
          name: string
          rest_days?: number[]
          staff_sees_planning?: boolean
          workspace_id: string
        }
        Update: {
          address?: string | null
          break_clocked?: boolean
          break_paid?: boolean
          break_rule_after_minutes?: number | null
          break_rule_minutes?: number | null
          city?: string | null
          clock_auto_approve?: boolean
          clock_method?: Database["public"]["Enums"]["clock_method"]
          closed_at?: string | null
          created_at?: string
          cuisine_type?: string | null
          description?: string | null
          id?: string
          logo_url?: string | null
          max_daily_minutes?: number
          max_weekly_minutes?: number
          min_rest_minutes?: number
          name?: string
          rest_days?: number[]
          staff_sees_planning?: boolean
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venues_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      waiter_profiles: {
        Row: {
          id: string
          languages: string[]
          primary_role: string | null
        }
        Insert: {
          id: string
          languages?: string[]
          primary_role?: string | null
        }
        Update: {
          id?: string
          languages?: string[]
          primary_role?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "waiter_profiles_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      week_templates: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          shifts: Json
          updated_at: string
          venue_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          shifts: Json
          updated_at?: string
          venue_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          shifts?: Json
          updated_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "week_templates_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_access_periods: {
        Row: {
          created_at: string
          document_limit_bytes: number | null
          ends_at: string | null
          id: string
          kind: string
          plan: string
          reason: string
          revoked_at: string | null
          starts_at: string
          subscription_id: string | null
          venue_limit: number
          workspace_id: string
        }
        Insert: {
          created_at?: string
          document_limit_bytes?: number | null
          ends_at?: string | null
          id?: string
          kind: string
          plan: string
          reason: string
          revoked_at?: string | null
          starts_at: string
          subscription_id?: string | null
          venue_limit: number
          workspace_id: string
        }
        Update: {
          created_at?: string
          document_limit_bytes?: number | null
          ends_at?: string | null
          id?: string
          kind?: string
          plan?: string
          reason?: string
          revoked_at?: string | null
          starts_at?: string
          subscription_id?: string | null
          venue_limit?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_access_periods_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "billing_subscriptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_access_periods_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_commercial_state: {
        Row: {
          created_at: string
          migration_review_required: boolean
          trial_started_at: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          migration_review_required?: boolean
          trial_started_at?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          migration_review_required?: boolean
          trial_started_at?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_commercial_state_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_export_codes: {
        Row: {
          code: string
          key: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          code: string
          key: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          code?: string
          key?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_export_codes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_file_cleanup: {
        Row: {
          attempts: number
          bucket_id: string
          created_at: string
          id: string
          last_error_code: string | null
          object_name: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          attempts?: number
          bucket_id: string
          created_at?: string
          id?: string
          last_error_code?: string | null
          object_name: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          attempts?: number
          bucket_id?: string
          created_at?: string
          id?: string
          last_error_code?: string | null
          object_name?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_file_cleanup_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_founder_offers: {
        Row: {
          activated_at: string | null
          created_at: string
          end_notice_at: string | null
          ended_at: string | null
          ends_at: string | null
          environment: string
          reserved_at: string | null
          source: string
          status: string
          subscription_id: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          activated_at?: string | null
          created_at?: string
          end_notice_at?: string | null
          ended_at?: string | null
          ends_at?: string | null
          environment: string
          reserved_at?: string | null
          source: string
          status: string
          subscription_id?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          activated_at?: string | null
          created_at?: string
          end_notice_at?: string | null
          ended_at?: string | null
          ends_at?: string | null
          environment?: string
          reserved_at?: string | null
          source?: string
          status?: string
          subscription_id?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_founder_offers_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "billing_subscriptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_founder_offers_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_members: {
        Row: {
          authority: Database["public"]["Enums"]["member_authority"]
          can_documents: boolean
          can_hours: boolean
          can_shifts: boolean
          can_staff: boolean
          can_venue: boolean
          created_at: string
          display_name: string
          email: string | null
          id: string
          left_at: string | null
          link_conflict_at: string | null
          phone: string | null
          scope: Database["public"]["Enums"]["venue_scope"]
          status: Database["public"]["Enums"]["member_status"]
          updated_at: string
          user_id: string | null
          workspace_id: string
        }
        Insert: {
          authority?: Database["public"]["Enums"]["member_authority"]
          can_documents?: boolean
          can_hours?: boolean
          can_shifts?: boolean
          can_staff?: boolean
          can_venue?: boolean
          created_at?: string
          display_name: string
          email?: string | null
          id?: string
          left_at?: string | null
          link_conflict_at?: string | null
          phone?: string | null
          scope?: Database["public"]["Enums"]["venue_scope"]
          status?: Database["public"]["Enums"]["member_status"]
          updated_at?: string
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          authority?: Database["public"]["Enums"]["member_authority"]
          can_documents?: boolean
          can_hours?: boolean
          can_shifts?: boolean
          can_staff?: boolean
          can_venue?: boolean
          created_at?: string
          display_name?: string
          email?: string | null
          id?: string
          left_at?: string | null
          link_conflict_at?: string | null
          phone?: string | null
          scope?: Database["public"]["Enums"]["venue_scope"]
          status?: Database["public"]["Enums"]["member_status"]
          updated_at?: string
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_surcharge_rules: {
        Row: {
          holiday_pct: number | null
          night_end: string
          night_pct: number | null
          night_start: string
          overtime_pct: number | null
          sunday_pct: number | null
          updated_at: string
          valid_from: string
          workspace_id: string
        }
        Insert: {
          holiday_pct?: number | null
          night_end?: string
          night_pct?: number | null
          night_start?: string
          overtime_pct?: number | null
          sunday_pct?: number | null
          updated_at?: string
          valid_from: string
          workspace_id: string
        }
        Update: {
          holiday_pct?: number | null
          night_end?: string
          night_pct?: number | null
          night_start?: string
          overtime_pct?: number | null
          sunday_pct?: number | null
          updated_at?: string
          valid_from?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_surcharge_rules_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          created_by: string | null
          data_deleted_at: string | null
          deleted_at: string | null
          id: string
          name: string
          plan: string
          staff_can_chat: boolean
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          data_deleted_at?: string | null
          deleted_at?: string | null
          id?: string
          name: string
          plan?: string
          staff_can_chat?: boolean
        }
        Update: {
          created_at?: string
          created_by?: string | null
          data_deleted_at?: string | null
          deleted_at?: string | null
          id?: string
          name?: string
          plan?: string
          staff_can_chat?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "workspaces_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_legal_terms: {
        Args: { p_version: string; p_workspace: string }
        Returns: undefined
      }
      add_copilot_message: {
        Args: {
          p_content: string
          p_conversation: string
          p_proposal?: Json
          p_role: string
          p_status?: string
        }
        Returns: string
      }
      add_member: {
        Args: {
          p_authority?: Database["public"]["Enums"]["member_authority"]
          p_perms?: Json
          p_person?: Json
          p_scope?: Database["public"]["Enums"]["venue_scope"]
          p_self?: boolean
          p_venues?: Json
          p_workspace: string
        }
        Returns: Json
      }
      add_shift_worker: {
        Args: { p_role?: string; p_shift: string; p_venue_member: string }
        Returns: {
          attendance_auto_approved: boolean
          attendance_reviewed_at: string | null
          attendance_reviewed_by: string | null
          confirmed_at: string | null
          created_at: string
          decline_reason: string | null
          hours_source: string | null
          id: string
          role_id: string | null
          shift_id: string
          status: Database["public"]["Enums"]["assignment_status"]
          venue_id: string
          venue_member_id: string
          worked_hours: number | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_assignments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_apply_workspace_action: {
        Args: {
          p_action: string
          p_classification?: string
          p_document_limit_bytes?: number
          p_expected_revision: string
          p_operation_id: string
          p_plan?: string
          p_reason: string
          p_venue_limit?: number
          p_workspace: string
        }
        Returns: Json
      }
      admin_delete_workspace_data: {
        Args: {
          p_confirm_name: string
          p_customer_request?: boolean
          p_operation: string
          p_reason: string
          p_workspace: string
        }
        Returns: Json
      }
      admin_get_account: {
        Args: { p_account: string; p_offset?: number }
        Returns: Json
      }
      admin_get_account_control: { Args: { p_account: string }; Returns: Json }
      admin_get_finance: { Args: { p_month?: string }; Returns: Json }
      admin_get_overview: { Args: never; Returns: Json }
      admin_get_workspace: {
        Args: {
          p_members_offset?: number
          p_periods_offset?: number
          p_venues_offset?: number
          p_workspace: string
        }
        Returns: Json
      }
      admin_get_workspace_control: {
        Args: { p_workspace: string }
        Returns: Json
      }
      admin_get_workspace_finance: {
        Args: { p_workspace: string }
        Returns: Json
      }
      admin_list_accounts: {
        Args: {
          p_classification?: string
          p_limit?: number
          p_offset?: number
          p_query?: string
          p_status?: string
        }
        Returns: Json
      }
      admin_list_activation: { Args: { p_offset?: number }; Returns: Json }
      admin_list_billing_adjustments: {
        Args: { p_offset?: number; p_open_only?: boolean; p_workspace?: string }
        Returns: Json
      }
      admin_list_expired_archives: {
        Args: { p_offset?: number }
        Returns: Json
      }
      admin_list_operations: {
        Args: { p_offset?: number; p_target: string; p_target_kind: string }
        Returns: Json
      }
      admin_list_rejected_billing_events: {
        Args: { p_offset?: number; p_open_only?: boolean }
        Returns: Json
      }
      admin_list_scheduled_billing_changes: {
        Args: {
          p_attention_only?: boolean
          p_limit?: number
          p_offset?: number
          p_workspace?: string
        }
        Returns: Json
      }
      admin_list_workspaces: {
        Args: {
          p_classification?: string
          p_limit?: number
          p_offset?: number
          p_plan?: string
          p_query?: string
          p_state?: string
        }
        Returns: Json
      }
      admin_resolve_billing_adjustment: {
        Args: { p_adjustment: string; p_environment: string; p_note: string }
        Returns: Json
      }
      admin_resolve_billing_event: {
        Args: { p_environment: string; p_event_id: string; p_note: string }
        Returns: Json
      }
      admin_resolve_scheduled_billing_change: {
        Args: { p_id: string; p_note: string }
        Returns: undefined
      }
      admin_retry_scheduled_billing_change: {
        Args: { p_id: string }
        Returns: undefined
      }
      admin_set_account_classification: {
        Args: {
          p_account: string
          p_classification: string
          p_expected_revision: string
          p_operation_id: string
          p_reason: string
        }
        Returns: Json
      }
      apply_copilot_proposal: {
        Args: { p_indexes?: number[]; p_proposal: string }
        Returns: Json
      }
      approve_clock_record: {
        Args: { p_assignment: string }
        Returns: {
          attendance_auto_approved: boolean
          attendance_reviewed_at: string | null
          attendance_reviewed_by: string | null
          confirmed_at: string | null
          created_at: string
          decline_reason: string | null
          hours_source: string | null
          id: string
          role_id: string | null
          shift_id: string
          status: Database["public"]["Enums"]["assignment_status"]
          venue_id: string
          venue_member_id: string
          worked_hours: number | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_assignments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      approve_regular_clock_records: {
        Args: {
          p_dry_run?: boolean
          p_from: string
          p_to: string
          p_workspace: string
        }
        Returns: number
      }
      assign: {
        Args: { p_role?: string; p_shift: string; p_venue_member: string }
        Returns: string
      }
      billing_apply_event: {
        Args: { p_environment: string; p_event: Json }
        Returns: Json
      }
      billing_attach_checkout_transaction: {
        Args: { p_checkout: string; p_transaction_id: string }
        Returns: undefined
      }
      billing_cancel_scheduled_change: {
        Args: { p_environment: string; p_user: string; p_workspace: string }
        Returns: undefined
      }
      billing_founder_offers_due: {
        Args: { p_environment: string }
        Returns: Json[]
      }
      billing_manage_context: {
        Args: { p_environment: string; p_user: string; p_workspace: string }
        Returns: Json
      }
      billing_prepare_change: {
        Args: {
          p_environment: string
          p_extra_venues: number
          p_plan: string
          p_user: string
          p_workspace: string
        }
        Returns: Json
      }
      billing_prepare_checkout: {
        Args: {
          p_environment: string
          p_extra_venues: number
          p_interval: string
          p_plan: string
          p_user: string
          p_workspace: string
        }
        Returns: Json
      }
      billing_prepare_lifecycle: {
        Args: {
          p_action: string
          p_environment: string
          p_user: string
          p_workspace: string
        }
        Returns: Json
      }
      billing_prepare_scheduled_change: {
        Args: {
          p_environment: string
          p_extra_venues: number
          p_interval: string
          p_plan: string
          p_user: string
          p_workspace: string
        }
        Returns: Json
      }
      billing_record_scheduled_change: {
        Args: {
          p_currency: string
          p_environment: string
          p_extra_venues: number
          p_from_items: Json
          p_interval: string
          p_plan: string
          p_renewal_cents: number
          p_target_items: Json
          p_user: string
          p_workspace: string
        }
        Returns: string
      }
      billing_scheduled_claim: {
        Args: { p_environment: string; p_limit?: number }
        Returns: {
          alert_email_attempts: number
          alert_emailed_at: string | null
          alert_kind: string | null
          applied_at: string | null
          attempts: number
          close_reason: string | null
          closed_at: string | null
          closed_by: string | null
          confirmed_at: string | null
          created_at: string
          currency: string
          effective_at: string
          environment: string
          from_interval: string
          from_items: Json
          id: string
          last_error_code: string | null
          next_attempt_at: string
          reminder_email_attempts: number
          reminder_emailed_at: string | null
          reminder_notified_at: string | null
          renewal_cents: number
          requested_by: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          subscription_id: string
          target_extra_venues: number
          target_interval: string
          target_items: Json
          target_plan: string
          workspace_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "billing_scheduled_changes"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      billing_scheduled_result: {
        Args: {
          p_error: string
          p_id: string
          p_ok: boolean
          p_permanent: boolean
        }
        Returns: undefined
      }
      claim_invite_send: {
        Args: {
          p_caller: string
          p_expires?: string
          p_member: string
          p_token_hash?: string
        }
        Returns: {
          channel: string
          display_name: string
          email: string
          venue_names: string[]
          workspace_name: string
        }[]
      }
      claim_invites: { Args: never; Returns: number }
      clock_break: {
        Args: { p_action: string; p_record: string }
        Returns: {
          clock_record_id: string
          created_at: string
          ended_at: string | null
          id: string
          started_at: string
          venue_id: string
        }
        SetofOptions: {
          from: "*"
          to: "shift_clock_breaks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      clock_punch: {
        Args: { p_action: string; p_assignment: string }
        Returns: {
          assignment_id: string | null
          break_clocked: boolean
          clock_in_at: string
          clock_out_at: string | null
          created_at: string
          id: string
          method: Database["public"]["Enums"]["clock_method"]
          note: string | null
          role_id: string | null
          shift_id: string | null
          venue_id: string
          venue_member_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_clock_records"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      clock_punch_unplanned: {
        Args: {
          p_action: string
          p_note?: string
          p_role?: string
          p_venue_member: string
        }
        Returns: {
          assignment_id: string | null
          break_clocked: boolean
          clock_in_at: string
          clock_out_at: string | null
          created_at: string
          id: string
          method: Database["public"]["Enums"]["clock_method"]
          note: string | null
          role_id: string | null
          shift_id: string | null
          venue_id: string
          venue_member_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_clock_records"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      close_unplanned_clock: {
        Args: { p_out: string; p_reason: string; p_record: string }
        Returns: {
          assignment_id: string | null
          break_clocked: boolean
          clock_in_at: string
          clock_out_at: string | null
          created_at: string
          id: string
          method: Database["public"]["Enums"]["clock_method"]
          note: string | null
          role_id: string | null
          shift_id: string | null
          venue_id: string
          venue_member_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_clock_records"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      confirm_my_assignments: {
        Args: { p_assignments: string[] }
        Returns: number
      }
      consume_invite: {
        Args: { p_hash: string; p_user: string }
        Returns: string
      }
      copilot_planning_snapshot: {
        Args: { p_venue: string; p_week_start: string }
        Returns: Json
      }
      correct_clock_break: {
        Args: { p_minutes: number; p_reason: string; p_record: string }
        Returns: {
          clock_record_id: string
          corrected_break_minutes: number | null
          corrected_by: string
          corrected_in_at: string | null
          corrected_out_at: string | null
          created_at: string
          id: string
          reason: string | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_clock_corrections"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      correct_clock_record: {
        Args: {
          p_in: string
          p_out: string
          p_reason: string
          p_record: string
        }
        Returns: {
          clock_record_id: string
          corrected_break_minutes: number | null
          corrected_by: string
          corrected_in_at: string | null
          corrected_out_at: string | null
          created_at: string
          id: string
          reason: string | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_clock_corrections"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_copilot_conversation: {
        Args: { p_venue: string }
        Returns: string
      }
      create_copilot_proposal: {
        Args: {
          p_conversation?: string
          p_payload: Json
          p_source?: string
          p_venue: string
          p_week_start: string
        }
        Returns: string
      }
      create_shifts: { Args: { p_plans: Json }; Returns: string[] }
      create_venue: {
        Args: {
          p_address?: string
          p_city?: string
          p_cuisine_type?: string
          p_description?: string
          p_logo_url?: string
          p_name: string
          p_workspace: string
        }
        Returns: string
      }
      create_workspace: {
        Args: { p_legal_version?: string; p_name: string }
        Returns: string
      }
      delete_account: { Args: { p_user: string }; Returns: undefined }
      delete_copilot_conversation: {
        Args: { p_conversation: string }
        Returns: undefined
      }
      delete_message: { Args: { p_message: string }; Returns: undefined }
      delete_shift: { Args: { p_shift: string }; Returns: undefined }
      delete_shift_template: {
        Args: { p_template: string }
        Returns: undefined
      }
      delete_venue_closure: { Args: { p_closure: string }; Returns: undefined }
      delete_week_template: { Args: { p_template: string }; Returns: undefined }
      edit_message: {
        Args: { p_content: string; p_message: string }
        Returns: undefined
      }
      enter_clock_record: {
        Args: {
          p_assignment: string
          p_in: string
          p_out: string
          p_reason: string
        }
        Returns: {
          attendance_auto_approved: boolean
          attendance_reviewed_at: string | null
          attendance_reviewed_by: string | null
          confirmed_at: string | null
          created_at: string
          decline_reason: string | null
          hours_source: string | null
          id: string
          role_id: string | null
          shift_id: string
          status: Database["public"]["Enums"]["assignment_status"]
          venue_id: string
          venue_member_id: string
          worked_hours: number | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_assignments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      export_workspace_data: { Args: { p_workspace: string }; Returns: Json }
      get_absence_availability: {
        Args: { p_from: string; p_to: string }
        Returns: {
          end_date: string
          end_time: string
          id: string
          member_id: string
          start_date: string
          start_time: string
          status: Database["public"]["Enums"]["absence_status"]
        }[]
      }
      get_absence_hour_credits: {
        Args: { p_absence: string }
        Returns: {
          conflict: boolean
          date: string
          minutes: number
        }[]
      }
      get_absence_summary: {
        Args: { p_from: string; p_to: string }
        Returns: {
          ferie_days: number
          inps_protocols: string
          malattia_days: number
          member_id: string
          member_name: string
          permesso_days: number
          permesso_hours: number
        }[]
      }
      get_chat_counterparts: {
        Args: { p_conversations: string[] }
        Returns: {
          avatar_url: string
          conversation_id: string
          name: string
          subtitle: string
        }[]
      }
      get_chat_unread_count: { Args: never; Returns: number }
      get_export_codes: { Args: { p_workspace: string }; Returns: Json }
      get_founder_offer: {
        Args: { p_environment: string; p_workspace: string }
        Returns: Json
      }
      get_hours_summary: {
        Args: { p_from: string; p_to: string }
        Returns: {
          hours: number
          member_id: string
          member_name: string
          roles: string
          shifts_count: number
          venue_closed: boolean
          venue_id: string
          venue_name: string
        }[]
      }
      get_hours_to_fix: {
        Args: { p_from: string; p_to: string; p_workspace: string }
        Returns: {
          assignment_id: string
          date: string
          end_time: string
          hours: number
          kind: string
          member_id: string
          member_name: string
          shift_id: string
          start_time: string
          title: string
          venue_id: string
          venue_name: string
        }[]
      }
      get_member_document_quota: { Args: { p_member: string }; Returns: Json }
      get_member_performance: {
        Args: { p_member: string }
        Returns: {
          declined_count: number
          month_hours: number
          month_shifts: number
          no_show_count: number
          past_total: number
          total_hours: number
          worked_count: number
        }[]
      }
      get_member_worked_shifts: {
        Args: { p_limit?: number; p_member: string }
        Returns: {
          date: string
          end_time: string
          hours: number
          id: string
          shift_id: string
          start_time: string
          status: Database["public"]["Enums"]["assignment_status"]
          title: string
          venue_id: string
          venue_name: string
          worked_hours: number
        }[]
      }
      get_my_context: { Args: never; Returns: Json }
      get_my_unplanned_clock: {
        Args: never
        Returns: {
          break_clocked: boolean
          clock_in_at: string
          note: string
          open_record_id: string
          role_id: string
          roles: Json
          venue_id: string
          venue_member_id: string
          venue_name: string
          workspace_name: string
        }[]
      }
      get_my_work_history_page: {
        Args: {
          p_before_date?: string
          p_before_key?: string
          p_limit?: number
        }
        Returns: {
          clock_edit: string
          clock_edit_reason: string
          clock_in_at: string
          clock_out_at: string
          counts: boolean
          date: string
          end_time: string
          hours: number
          hours_source: string
          key: string
          logo_url: string
          pending_reason: string
          planned_hours: number
          proposed_hours: number
          role_name: string
          shift_id: string
          start_time: string
          title: string
          venue_name: string
          worked_hours: number
        }[]
      }
      get_my_work_history_range: {
        Args: { p_from: string; p_to: string }
        Returns: {
          clock_edit: string
          clock_edit_reason: string
          clock_in_at: string
          clock_out_at: string
          counts: boolean
          date: string
          end_time: string
          hours: number
          hours_source: string
          key: string
          logo_url: string
          pending_reason: string
          planned_hours: number
          proposed_hours: number
          role_name: string
          shift_id: string
          start_time: string
          title: string
          venue_name: string
          worked_hours: number
        }[]
      }
      get_my_work_history_totals: {
        Args: never
        Returns: {
          pending_count: number
          pending_hours: number
          total_count: number
          total_hours: number
        }[]
      }
      get_my_work_totals: {
        Args: { p_from: string; p_to: string }
        Returns: {
          pending_count: number
          pending_hours: number
          total_count: number
          total_hours: number
        }[]
      }
      get_open_unplanned_clocks: {
        Args: { p_workspace: string }
        Returns: {
          avatar_url: string
          can_manage: boolean
          clock_in_at: string
          member_id: string
          member_name: string
          note: string
          record_id: string
          role_name: string
          venue_id: string
          venue_member_id: string
          venue_name: string
        }[]
      }
      get_owner_past_shifts_count: {
        Args: {
          p_from?: string
          p_member_ids?: string[]
          p_query?: string
          p_role_ids?: string[]
          p_status?: string
          p_to?: string
          p_venue_ids: string[]
        }
        Returns: number
      }
      get_owner_past_shifts_page: {
        Args: {
          p_before_date?: string
          p_before_id?: string
          p_before_start?: string
          p_from?: string
          p_limit?: number
          p_member_ids?: string[]
          p_query?: string
          p_role_ids?: string[]
          p_status?: string
          p_to?: string
          p_venue_ids: string[]
        }
        Returns: {
          break_minutes: number
          break_paid: boolean
          created_at: string
          date: string
          description: string | null
          end_time: string
          id: string
          positions_filled: number
          positions_total: number
          published_at: string | null
          published_by: string | null
          recorded_at: string | null
          recorded_by: string | null
          require_confirmation: boolean
          start_time: string
          status: Database["public"]["Enums"]["shift_status"]
          title: string
          unplanned: boolean
          venue_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "shifts"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_pending_legal_acceptances: {
        Args: never
        Returns: {
          can_accept: boolean
          workspace_id: string
          workspace_name: string
        }[]
      }
      get_platform_admin_access: { Args: never; Returns: Json }
      get_publish_preview: {
        Args: { p_from: string; p_to: string; p_venues: string[] }
        Returns: Json
      }
      get_staff_planning: {
        Args: { p_from: string; p_to: string }
        Returns: {
          avatar_url: string
          date: string
          end_time: string
          is_me: boolean
          member_name: string
          role_name: string
          shift_id: string
          start_time: string
          title: string
          venue_id: string
          venue_logo_url: string
          venue_member_id: string
          venue_name: string
        }[]
      }
      get_surcharge_rules: { Args: { p_workspace: string }; Returns: Json }
      get_workspace_absence_summary: {
        Args: { p_from: string; p_to: string; p_workspace: string }
        Returns: {
          conflict_hours: number
          ferie_days: number
          ferie_hours: number
          inps_protocols: string
          malattia_days: number
          malattia_hours: number
          member_id: string
          member_name: string
          missing_certificates: number
          permesso_days: number
          permesso_hours: number
          permesso_recognized_hours: number
        }[]
      }
      get_workspace_access: { Args: { p_workspace: string }; Returns: Json }
      get_workspace_billing: { Args: { p_workspace: string }; Returns: Json }
      get_workspace_contacts: {
        Args: never
        Returns: {
          avatar_url: string
          is_manager: boolean
          member_id: string
          name: string
          user_id: string
          venues: string
          workspace_id: string
          workspace_name: string
        }[]
      }
      get_workspace_hours_daily: {
        Args: { p_from: string; p_to: string; p_workspace: string }
        Returns: {
          break_minutes: number
          break_paid: boolean
          clock_in: string
          clock_out: string
          date: string
          hours: number
          kind: string
          member_id: string
          member_name: string
          note: string
          title: string
          venue_name: string
        }[]
      }
      get_workspace_hours_summary: {
        Args: { p_from: string; p_to: string; p_workspace: string }
        Returns: {
          approved_hours: number
          hours: number
          member_id: string
          member_name: string
          paid_break_hours: number
          proposed_hours: number
          roles: string
          shifts_count: number
          to_review_count: number
          unpaid_break_hours: number
          untracked_hours: number
          venue_closed: boolean
          venue_id: string
          venue_name: string
        }[]
      }
      get_workspace_surcharges: {
        Args: { p_from: string; p_to: string; p_workspace: string }
        Returns: {
          clock_in: string
          clock_out: string
          date: string
          hours: number
          kind: string
          member_id: string
          member_name: string
          percentage: number
          title: string
          venue_name: string
        }[]
      }
      grant_workspace_access: {
        Args: {
          p_ends_at: string
          p_kind: string
          p_plan: string
          p_reason: string
          p_starts_at: string
          p_venue_limit: number
          p_workspace: string
        }
        Returns: string
      }
      leave: {
        Args: { p_member: string; p_venue?: string }
        Returns: undefined
      }
      local_now: { Args: never; Returns: string }
      mark_chats_delivered: { Args: never; Returns: number }
      mark_conversation_read: {
        Args: { p_conversation: string }
        Returns: undefined
      }
      move_assignment: {
        Args: { p_assignment: string; p_to_date?: string; p_to_shift?: string }
        Returns: string
      }
      notification_category: {
        Args: { t: Database["public"]["Enums"]["notification_type"] }
        Returns: string
      }
      open_conversation: {
        Args: { p_member?: string; p_workspace?: string }
        Returns: string
      }
      peek_invite: {
        Args: { p_hash: string }
        Returns: {
          display_name: string
          email: string
          workspace_name: string
        }[]
      }
      publish_shifts: {
        Args: { p_notify: boolean; p_shifts: string[] }
        Returns: Json
      }
      reassign: {
        Args: { p_assignment: string; p_to_venue_member: string }
        Returns: string
      }
      record_absence: {
        Args: {
          p_end: string
          p_end_time?: string
          p_inps_protocol?: string
          p_kind: Database["public"]["Enums"]["absence_kind"]
          p_member: string
          p_note?: string
          p_start: string
          p_start_time?: string
        }
        Returns: string
      }
      record_attendance: {
        Args: { p_assignment: string; p_patch: Json }
        Returns: {
          attendance_auto_approved: boolean
          attendance_reviewed_at: string | null
          attendance_reviewed_by: string | null
          confirmed_at: string | null
          created_at: string
          decline_reason: string | null
          hours_source: string | null
          id: string
          role_id: string | null
          shift_id: string
          status: Database["public"]["Enums"]["assignment_status"]
          venue_id: string
          venue_member_id: string
          worked_hours: number | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_assignments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_draft_as_done: { Args: { p_shift: string }; Returns: undefined }
      record_past_shift: {
        Args: {
          p_break_minutes: number
          p_date: string
          p_end: string
          p_note: string
          p_notify?: boolean
          p_staff: Json
          p_start: string
          p_title: string
          p_venue: string
        }
        Returns: string
      }
      register_push_token: {
        Args: { p_platform: string; p_token: string }
        Returns: undefined
      }
      reject_copilot_proposal: {
        Args: { p_note?: string; p_proposal: string }
        Returns: undefined
      }
      remove_member: {
        Args: { p_member: string; p_venue?: string }
        Returns: undefined
      }
      rename_week_template: {
        Args: { p_name: string; p_template: string }
        Returns: undefined
      }
      request_absence: {
        Args: {
          p_end: string
          p_end_time?: string
          p_inps_protocol?: string
          p_kind: Database["public"]["Enums"]["absence_kind"]
          p_note?: string
          p_start: string
          p_start_time?: string
          p_workspace: string
        }
        Returns: string
      }
      request_shift_change: {
        Args: {
          p_assignment: string
          p_end?: string
          p_kind?: Database["public"]["Enums"]["change_request_kind"]
          p_reason: string
          p_start?: string
        }
        Returns: string
      }
      resolve_absence: {
        Args: { p_absence: string; p_approve: boolean; p_note?: string }
        Returns: undefined
      }
      resolve_shift_change_request: {
        Args: {
          p_approve: boolean
          p_note?: string
          p_replacement?: string
          p_request: string
        }
        Returns: undefined
      }
      respond_assignment: {
        Args: {
          p_assignment: string
          p_reason?: string
          p_status: Database["public"]["Enums"]["assignment_status"]
        }
        Returns: {
          attendance_auto_approved: boolean
          attendance_reviewed_at: string | null
          attendance_reviewed_by: string | null
          confirmed_at: string | null
          created_at: string
          decline_reason: string | null
          hours_source: string | null
          id: string
          role_id: string | null
          shift_id: string
          status: Database["public"]["Enums"]["assignment_status"]
          venue_id: string
          venue_member_id: string
          worked_hours: number | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_assignments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      respond_to_invite: {
        Args: { p_accept: boolean; p_member: string }
        Returns: undefined
      }
      save_export_codes: {
        Args: { p_codes: Json; p_workspace: string }
        Returns: undefined
      }
      save_shift_template: {
        Args: { p_template: Json; p_venue: string }
        Returns: string
      }
      save_surcharge_rules: {
        Args: { p_rules: Json; p_valid_from: string; p_workspace: string }
        Returns: undefined
      }
      save_venue_closure: {
        Args: {
          p_end: string
          p_reason?: string
          p_repeat_yearly?: boolean
          p_start: string
          p_venue: string
        }
        Returns: string
      }
      save_week_template: {
        Args: { p_name: string; p_venue: string; p_week_start: string }
        Returns: string
      }
      set_absence_hour_credit: {
        Args: { p_absence: string; p_date: string; p_minutes?: number }
        Returns: undefined
      }
      set_absence_inps_protocol: {
        Args: { p_absence: string; p_protocol: string }
        Returns: undefined
      }
      set_assignment_role: {
        Args: { p_assignment: string; p_role: string }
        Returns: undefined
      }
      set_member_access: {
        Args: {
          p_authority: Database["public"]["Enums"]["member_authority"]
          p_member: string
          p_perms?: Json
          p_scope?: Database["public"]["Enums"]["venue_scope"]
          p_scope_venues?: string[]
        }
        Returns: undefined
      }
      set_member_break_clocked: {
        Args: { p_clocked?: boolean; p_venue_member: string }
        Returns: {
          break_clocked: boolean | null
          clock_method: Database["public"]["Enums"]["clock_method"] | null
          clock_unplanned: boolean
          created_at: string
          employment_type: Database["public"]["Enums"]["employment_type"]
          id: string
          left_at: string | null
          member_id: string
          venue_id: string
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "venue_members"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_member_clock_method: {
        Args: {
          p_method?: Database["public"]["Enums"]["clock_method"]
          p_venue_member: string
        }
        Returns: {
          break_clocked: boolean | null
          clock_method: Database["public"]["Enums"]["clock_method"] | null
          clock_unplanned: boolean
          created_at: string
          employment_type: Database["public"]["Enums"]["employment_type"]
          id: string
          left_at: string | null
          member_id: string
          venue_id: string
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "venue_members"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_member_clock_unplanned: {
        Args: { p_enabled: boolean; p_venue_member: string }
        Returns: {
          break_clocked: boolean | null
          clock_method: Database["public"]["Enums"]["clock_method"] | null
          clock_unplanned: boolean
          created_at: string
          employment_type: Database["public"]["Enums"]["employment_type"]
          id: string
          left_at: string | null
          member_id: string
          venue_id: string
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "venue_members"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_member_roles: {
        Args: { p_role_ids: string[]; p_venue_member: string }
        Returns: undefined
      }
      set_member_venue: {
        Args: {
          p_employment_type?: Database["public"]["Enums"]["employment_type"]
          p_member: string
          p_role_ids?: string[]
          p_venue: string
        }
        Returns: string
      }
      set_shift_status: {
        Args: {
          p_shift: string
          p_status: Database["public"]["Enums"]["shift_status"]
        }
        Returns: undefined
      }
      set_venue_break_clocked: {
        Args: { p_clocked: boolean; p_venue: string }
        Returns: {
          address: string | null
          break_clocked: boolean
          break_paid: boolean
          break_rule_after_minutes: number | null
          break_rule_minutes: number | null
          city: string | null
          clock_auto_approve: boolean
          clock_method: Database["public"]["Enums"]["clock_method"]
          closed_at: string | null
          created_at: string
          cuisine_type: string | null
          description: string | null
          id: string
          logo_url: string | null
          max_daily_minutes: number
          max_weekly_minutes: number
          min_rest_minutes: number
          name: string
          rest_days: number[]
          staff_sees_planning: boolean
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "venues"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_venue_break_policy: {
        Args: {
          p_paid: boolean
          p_rule_after_minutes?: number
          p_rule_minutes?: number
          p_venue: string
        }
        Returns: {
          address: string | null
          break_clocked: boolean
          break_paid: boolean
          break_rule_after_minutes: number | null
          break_rule_minutes: number | null
          city: string | null
          clock_auto_approve: boolean
          clock_method: Database["public"]["Enums"]["clock_method"]
          closed_at: string | null
          created_at: string
          cuisine_type: string | null
          description: string | null
          id: string
          logo_url: string | null
          max_daily_minutes: number
          max_weekly_minutes: number
          min_rest_minutes: number
          name: string
          rest_days: number[]
          staff_sees_planning: boolean
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "venues"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_venue_clock_auto_approve: {
        Args: { p_on: boolean; p_venue: string }
        Returns: {
          address: string | null
          break_clocked: boolean
          break_paid: boolean
          break_rule_after_minutes: number | null
          break_rule_minutes: number | null
          city: string | null
          clock_auto_approve: boolean
          clock_method: Database["public"]["Enums"]["clock_method"]
          closed_at: string | null
          created_at: string
          cuisine_type: string | null
          description: string | null
          id: string
          logo_url: string | null
          max_daily_minutes: number
          max_weekly_minutes: number
          min_rest_minutes: number
          name: string
          rest_days: number[]
          staff_sees_planning: boolean
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "venues"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_venue_clock_method: {
        Args: {
          p_method: Database["public"]["Enums"]["clock_method"]
          p_venue: string
        }
        Returns: {
          address: string | null
          break_clocked: boolean
          break_paid: boolean
          break_rule_after_minutes: number | null
          break_rule_minutes: number | null
          city: string | null
          clock_auto_approve: boolean
          clock_method: Database["public"]["Enums"]["clock_method"]
          closed_at: string | null
          created_at: string
          cuisine_type: string | null
          description: string | null
          id: string
          logo_url: string | null
          max_daily_minutes: number
          max_weekly_minutes: number
          min_rest_minutes: number
          name: string
          rest_days: number[]
          staff_sees_planning: boolean
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "venues"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_venue_closed: {
        Args: { p_closed: boolean; p_venue: string }
        Returns: undefined
      }
      set_venue_rest_days: {
        Args: { p_days: number[]; p_venue: string }
        Returns: {
          address: string | null
          break_clocked: boolean
          break_paid: boolean
          break_rule_after_minutes: number | null
          break_rule_minutes: number | null
          city: string | null
          clock_auto_approve: boolean
          clock_method: Database["public"]["Enums"]["clock_method"]
          closed_at: string | null
          created_at: string
          cuisine_type: string | null
          description: string | null
          id: string
          logo_url: string | null
          max_daily_minutes: number
          max_weekly_minutes: number
          min_rest_minutes: number
          name: string
          rest_days: number[]
          staff_sees_planning: boolean
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "venues"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_venue_scheduling_rules: {
        Args: {
          p_max_daily_minutes: number
          p_max_weekly_minutes: number
          p_min_rest_minutes: number
          p_venue: string
        }
        Returns: {
          address: string | null
          break_clocked: boolean
          break_paid: boolean
          break_rule_after_minutes: number | null
          break_rule_minutes: number | null
          city: string | null
          clock_auto_approve: boolean
          clock_method: Database["public"]["Enums"]["clock_method"]
          closed_at: string | null
          created_at: string
          cuisine_type: string | null
          description: string | null
          id: string
          logo_url: string | null
          max_daily_minutes: number
          max_weekly_minutes: number
          min_rest_minutes: number
          name: string
          rest_days: number[]
          staff_sees_planning: boolean
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "venues"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      shift_counted_hours: {
        Args: {
          p_break_minutes: number
          p_break_paid: boolean
          p_end: string
          p_start: string
        }
        Returns: number
      }
      shift_duration_hours: {
        Args: { p_end: string; p_start: string }
        Returns: number
      }
      shift_ends_at: {
        Args: { p_date: string; p_end: string; p_start: string }
        Returns: string
      }
      start_workspace_trial: { Args: { p_workspace: string }; Returns: string }
      transfer_ownership: {
        Args: { p_member: string; p_workspace: string }
        Returns: undefined
      }
      unassign: { Args: { p_assignment: string }; Returns: undefined }
      update_member: {
        Args: { p_member: string; p_patch: Json }
        Returns: undefined
      }
      update_shift: {
        Args: { p_payload: Json; p_shift: string }
        Returns: undefined
      }
      void_clock_record: {
        Args: { p_assignment: string; p_reason: string }
        Returns: {
          assignment_id: string | null
          break_clocked: boolean
          clock_in_at: string
          clock_out_at: string | null
          created_at: string
          id: string
          method: Database["public"]["Enums"]["clock_method"]
          note: string | null
          role_id: string | null
          shift_id: string | null
          venue_id: string
          venue_member_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_clock_records"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      void_unplanned_clock: {
        Args: { p_reason: string; p_record: string }
        Returns: {
          assignment_id: string | null
          break_clocked: boolean
          clock_in_at: string
          clock_out_at: string | null
          created_at: string
          id: string
          method: Database["public"]["Enums"]["clock_method"]
          note: string | null
          role_id: string | null
          shift_id: string | null
          venue_id: string
          venue_member_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_clock_records"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      withdraw_absence: { Args: { p_absence: string }; Returns: undefined }
      withdraw_shift_change_request: {
        Args: { p_request: string }
        Returns: undefined
      }
    }
    Enums: {
      absence_kind: "ferie" | "permesso" | "malattia"
      absence_status: "pending" | "approved" | "rejected" | "withdrawn"
      assignment_status: "assigned" | "confirmed" | "declined" | "no_show"
      change_request_kind: "substitution" | "hours"
      change_request_status: "pending" | "approved" | "rejected" | "withdrawn"
      clock_method: "manual" | "app" | "qr" | "geolocation"
      employment_type: "fisso" | "a_chiamata"
      member_authority: "owner" | "collaborator" | "none"
      member_status: "invited" | "active" | "left"
      message_kind:
        | "text"
        | "shift_change_request"
        | "shift_change_response"
        | "absence_request"
        | "absence_response"
      notification_type:
        | "new_message"
        | "shift_assigned"
        | "staff_invite"
        | "staff_response"
        | "staff_removed"
        | "shift_cancelled"
        | "shift_updated"
        | "shift_unassigned"
        | "shift_change_request"
        | "shift_change_response"
        | "shift_declined"
        | "staff_linked"
        | "team_linked"
        | "team_joined"
        | "team_removed"
        | "absence_request"
        | "absence_response"
        | "absence_sick"
        | "archive_reminder"
        | "shift_reconfirmed"
        | "clock_reminder"
        | "billing_change_reminder"
        | "billing_admin_alert"
        | "shift_published"
        | "shift_drafts_reminder"
        | "founder_offer_ending"
      shift_status: "open" | "closed" | "cancelled"
      venue_scope: "all" | "selected"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      absence_kind: ["ferie", "permesso", "malattia"],
      absence_status: ["pending", "approved", "rejected", "withdrawn"],
      assignment_status: ["assigned", "confirmed", "declined", "no_show"],
      change_request_kind: ["substitution", "hours"],
      change_request_status: ["pending", "approved", "rejected", "withdrawn"],
      clock_method: ["manual", "app", "qr", "geolocation"],
      employment_type: ["fisso", "a_chiamata"],
      member_authority: ["owner", "collaborator", "none"],
      member_status: ["invited", "active", "left"],
      message_kind: [
        "text",
        "shift_change_request",
        "shift_change_response",
        "absence_request",
        "absence_response",
      ],
      notification_type: [
        "new_message",
        "shift_assigned",
        "staff_invite",
        "staff_response",
        "staff_removed",
        "shift_cancelled",
        "shift_updated",
        "shift_unassigned",
        "shift_change_request",
        "shift_change_response",
        "shift_declined",
        "staff_linked",
        "team_linked",
        "team_joined",
        "team_removed",
        "absence_request",
        "absence_response",
        "absence_sick",
        "archive_reminder",
        "shift_reconfirmed",
        "clock_reminder",
        "billing_change_reminder",
        "billing_admin_alert",
        "shift_published",
        "shift_drafts_reminder",
        "founder_offer_ending",
      ],
      shift_status: ["open", "closed", "cancelled"],
      venue_scope: ["all", "selected"],
    },
  },
} as const
