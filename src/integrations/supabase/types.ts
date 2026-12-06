export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      active_capture_certificates: {
        Row: {
          created_at: string
          created_by: string
          file_name: string | null
          file_path: string | null
          id: string
          mime_type: string | null
          prospect_id: string
          protocol: string
          received_at: string | null
          requested_at: string
          size_bytes: number | null
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string
          file_name?: string | null
          file_path?: string | null
          id?: string
          mime_type?: string | null
          prospect_id: string
          protocol?: string
          received_at?: string | null
          requested_at?: string
          size_bytes?: number | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          file_name?: string | null
          file_path?: string | null
          id?: string
          mime_type?: string | null
          prospect_id?: string
          protocol?: string
          received_at?: string | null
          requested_at?: string
          size_bytes?: number | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "active_capture_certificates_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: true
            referencedRelation: "active_capture_prospects"
            referencedColumns: ["id"]
          },
        ]
      }
      active_capture_itbi_rejections: {
        Row: {
          credential_updated_at: string
          rejected_at: string
          user_id: string
        }
        Insert: {
          credential_updated_at: string
          rejected_at?: string
          user_id: string
        }
        Update: {
          credential_updated_at?: string
          rejected_at?: string
          user_id?: string
        }
        Relationships: []
      }
      active_capture_notes: {
        Row: {
          body: string
          created_at: string
          created_by: string
          id: string
          prospect_id: string
        }
        Insert: {
          body: string
          created_at?: string
          created_by?: string
          id?: string
          prospect_id: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string
          id?: string
          prospect_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "active_capture_notes_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "active_capture_prospects"
            referencedColumns: ["id"]
          },
        ]
      }
      active_capture_prospects: {
        Row: {
          created_at: string
          created_by: string
          id: string
          inscricao: string
          itbi_value: number | null
          matricula: string | null
          next_action_at: string | null
          next_action_note: string
          notes: string
          owner_name: string | null
          property_area_m2: number | null
          property_areas: Json
          status: string
          updated_at: string
          venal_value: number | null
        }
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          inscricao: string
          itbi_value?: number | null
          matricula?: string | null
          next_action_at?: string | null
          next_action_note?: string
          notes?: string
          owner_name?: string | null
          property_area_m2?: number | null
          property_areas?: Json
          status?: string
          updated_at?: string
          venal_value?: number | null
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          inscricao?: string
          itbi_value?: number | null
          matricula?: string | null
          next_action_at?: string | null
          next_action_note?: string
          notes?: string
          owner_name?: string | null
          property_area_m2?: number | null
          property_areas?: Json
          status?: string
          updated_at?: string
          venal_value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "active_capture_prospects_inscricao_fkey"
            columns: ["inscricao"]
            isOneToOne: false
            referencedRelation: "city_property_registry"
            referencedColumns: ["inscricao"]
          },
        ]
      }
      active_capture_query_log: {
        Row: {
          id: string
          inscricao: string
          portal: string
          queried_at: string
          user_id: string
        }
        Insert: {
          id?: string
          inscricao: string
          portal: string
          queried_at?: string
          user_id: string
        }
        Update: {
          id?: string
          inscricao?: string
          portal?: string
          queried_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "active_capture_query_log_inscricao_fkey"
            columns: ["inscricao"]
            isOneToOne: false
            referencedRelation: "city_property_registry"
            referencedColumns: ["inscricao"]
          },
        ]
      }
      agent_training_assets: {
        Row: {
          asset_path: string
          content: string
          created_at: string
          profile_slug: string
          source_blob_sha: string
          version: number
        }
        Insert: {
          asset_path: string
          content: string
          created_at?: string
          profile_slug: string
          source_blob_sha: string
          version: number
        }
        Update: {
          asset_path?: string
          content?: string
          created_at?: string
          profile_slug?: string
          source_blob_sha?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "agent_training_assets_profile_slug_version_fkey"
            columns: ["profile_slug", "version"]
            isOneToOne: false
            referencedRelation: "agent_training_versions"
            referencedColumns: ["profile_slug", "version"]
          },
        ]
      }
      agent_training_bindings: {
        Row: {
          agent_key: string
          created_at: string
          display_name_override: string | null
          enabled: boolean
          profile_slug: string
          updated_at: string
        }
        Insert: {
          agent_key: string
          created_at?: string
          display_name_override?: string | null
          enabled?: boolean
          profile_slug: string
          updated_at?: string
        }
        Update: {
          agent_key?: string
          created_at?: string
          display_name_override?: string | null
          enabled?: boolean
          profile_slug?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_training_bindings_profile_slug_fkey"
            columns: ["profile_slug"]
            isOneToOne: false
            referencedRelation: "agent_training_profiles"
            referencedColumns: ["slug"]
          },
        ]
      }
      agent_training_profiles: {
        Row: {
          active_version: number | null
          created_at: string
          slug: string
          title: string
          updated_at: string
        }
        Insert: {
          active_version?: number | null
          created_at?: string
          slug: string
          title: string
          updated_at?: string
        }
        Update: {
          active_version?: number | null
          created_at?: string
          slug?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      agent_training_versions: {
        Row: {
          created_at: string
          package: Json
          profile_slug: string
          source_commit: string
          version: number
        }
        Insert: {
          created_at?: string
          package: Json
          profile_slug: string
          source_commit: string
          version: number
        }
        Update: {
          created_at?: string
          package?: Json
          profile_slug?: string
          source_commit?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "agent_training_versions_profile_slug_fkey"
            columns: ["profile_slug"]
            isOneToOne: false
            referencedRelation: "agent_training_profiles"
            referencedColumns: ["slug"]
          },
        ]
      }
      appointments: {
        Row: {
          appointment_date: string
          appointment_time: string | null
          category: string
          created_at: string
          description: string
          id: string
          observation: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          appointment_date: string
          appointment_time?: string | null
          category: string
          created_at?: string
          description?: string
          id?: string
          observation?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          appointment_date?: string
          appointment_time?: string | null
          category?: string
          created_at?: string
          description?: string
          id?: string
          observation?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      assistant_memory: {
        Row: {
          content: string
          created_at: string
          id: string
          keywords: string[]
          kind: string
          last_used_at: string | null
          scope: string
          source_excerpt: string | null
          status: string
          title: string
          updated_at: string
          user_id: string | null
          uses: number
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          keywords?: string[]
          kind: string
          last_used_at?: string | null
          scope: string
          source_excerpt?: string | null
          status?: string
          title: string
          updated_at?: string
          user_id?: string | null
          uses?: number
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          keywords?: string[]
          kind?: string
          last_used_at?: string | null
          scope?: string
          source_excerpt?: string | null
          status?: string
          title?: string
          updated_at?: string
          user_id?: string | null
          uses?: number
        }
        Relationships: []
      }
      assisted_property_search_results: {
        Row: {
          area_m2: number | null
          bathrooms: number | null
          bedrooms: number | null
          captured_at: string
          city: string | null
          condo_fee: number | null
          cover_image_url: string | null
          external_url: string
          id: string
          iptu: number | null
          match_score: number
          neighborhood: string | null
          parking_spaces: number | null
          price: number | null
          property_type: string | null
          reference_code: string | null
          search_id: string
          source_domain: string
          source_id: string
          source_name: string
          suites: number | null
          title: string
          transaction: string | null
        }
        Insert: {
          area_m2?: number | null
          bathrooms?: number | null
          bedrooms?: number | null
          captured_at?: string
          city?: string | null
          condo_fee?: number | null
          cover_image_url?: string | null
          external_url: string
          id?: string
          iptu?: number | null
          match_score?: number
          neighborhood?: string | null
          parking_spaces?: number | null
          price?: number | null
          property_type?: string | null
          reference_code?: string | null
          search_id: string
          source_domain: string
          source_id: string
          source_name: string
          suites?: number | null
          title: string
          transaction?: string | null
        }
        Update: {
          area_m2?: number | null
          bathrooms?: number | null
          bedrooms?: number | null
          captured_at?: string
          city?: string | null
          condo_fee?: number | null
          cover_image_url?: string | null
          external_url?: string
          id?: string
          iptu?: number | null
          match_score?: number
          neighborhood?: string | null
          parking_spaces?: number | null
          price?: number | null
          property_type?: string | null
          reference_code?: string | null
          search_id?: string
          source_domain?: string
          source_id?: string
          source_name?: string
          suites?: number | null
          title?: string
          transaction?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assisted_property_search_results_search_id_fkey"
            columns: ["search_id"]
            isOneToOne: false
            referencedRelation: "assisted_property_searches"
            referencedColumns: ["id"]
          },
        ]
      }
      assisted_property_search_source_runs: {
        Row: {
          created_at: string
          finished_at: string | null
          id: string
          message: string | null
          result_count: number
          search_id: string
          source_id: string
          source_name: string
          started_at: string | null
          status: string
        }
        Insert: {
          created_at?: string
          finished_at?: string | null
          id?: string
          message?: string | null
          result_count?: number
          search_id: string
          source_id: string
          source_name: string
          started_at?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          finished_at?: string | null
          id?: string
          message?: string | null
          result_count?: number
          search_id?: string
          source_id?: string
          source_name?: string
          started_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "assisted_property_search_source_runs_search_id_fkey"
            columns: ["search_id"]
            isOneToOne: false
            referencedRelation: "assisted_property_searches"
            referencedColumns: ["id"]
          },
        ]
      }
      assisted_property_search_work: {
        Row: {
          pending: Json
          search_id: string
          source_id: string
          stats: Json
          updated_at: string
        }
        Insert: {
          pending?: Json
          search_id: string
          source_id: string
          stats?: Json
          updated_at?: string
        }
        Update: {
          pending?: Json
          search_id?: string
          source_id?: string
          stats?: Json
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "assisted_property_search_work_search_id_fkey"
            columns: ["search_id"]
            isOneToOne: false
            referencedRelation: "assisted_property_searches"
            referencedColumns: ["id"]
          },
        ]
      }
      assisted_property_searches: {
        Row: {
          completed_sources: number
          created_at: string
          created_by: string
          duplicate_count: number
          error_message: string | null
          failed_sources: number
          filters: Json
          finished_at: string | null
          id: string
          requested_sources: Json
          result_count: number
          source_count: number
          started_at: string | null
          status: string
        }
        Insert: {
          completed_sources?: number
          created_at?: string
          created_by: string
          duplicate_count?: number
          error_message?: string | null
          failed_sources?: number
          filters?: Json
          finished_at?: string | null
          id?: string
          requested_sources?: Json
          result_count?: number
          source_count?: number
          started_at?: string | null
          status?: string
        }
        Update: {
          completed_sources?: number
          created_at?: string
          created_by?: string
          duplicate_count?: number
          error_message?: string | null
          failed_sources?: number
          filters?: Json
          finished_at?: string | null
          id?: string
          requested_sources?: Json
          result_count?: number
          source_count?: number
          started_at?: string | null
          status?: string
        }
        Relationships: []
      }
      attendance_checkin_attempts: {
        Row: {
          attempted_at: string
          broker_id: string
          id: number
          success: boolean
        }
        Insert: {
          attempted_at?: string
          broker_id: string
          id?: number
          success: boolean
        }
        Update: {
          attempted_at?: string
          broker_id?: string
          id?: number
          success?: boolean
        }
        Relationships: []
      }
      attendance_checkin_snapshot: {
        Row: {
          active: boolean
          broker_id: string
          broker_name: string
          checked_in_at: string | null
          checkin_date: string | null
          photo_url: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          broker_id: string
          broker_name: string
          checked_in_at?: string | null
          checkin_date?: string | null
          photo_url?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          broker_id?: string
          broker_name?: string
          checked_in_at?: string | null
          checkin_date?: string | null
          photo_url?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_checkin_snapshot_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: true
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_checkins: {
        Row: {
          broker_id: string
          checked_in_at: string
          checkin_date: string
          id: string
        }
        Insert: {
          broker_id: string
          checked_in_at?: string
          checkin_date: string
          id?: string
        }
        Update: {
          broker_id?: string
          checked_in_at?: string
          checkin_date?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_checkins_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_days: {
        Row: {
          attendance_date: string
          closed_at: string | null
          closed_reason: string | null
          created_at: string
          created_by: string | null
          drawn_at: string | null
          id: string
        }
        Insert: {
          attendance_date?: string
          closed_at?: string | null
          closed_reason?: string | null
          created_at?: string
          created_by?: string | null
          drawn_at?: string | null
          id?: string
        }
        Update: {
          attendance_date?: string
          closed_at?: string | null
          closed_reason?: string | null
          created_at?: string
          created_by?: string | null
          drawn_at?: string | null
          id?: string
        }
        Relationships: []
      }
      attendance_draw_audit: {
        Row: {
          algorithm: string
          day_id: string
          drawn_at: string
          eligible_count: number
          eligible_fingerprint: string | null
          order_fingerprint: string
          performed_by: string | null
        }
        Insert: {
          algorithm?: string
          day_id: string
          drawn_at?: string
          eligible_count: number
          eligible_fingerprint?: string | null
          order_fingerprint: string
          performed_by?: string | null
        }
        Update: {
          algorithm?: string
          day_id?: string
          drawn_at?: string
          eligible_count?: number
          eligible_fingerprint?: string | null
          order_fingerprint?: string
          performed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attendance_draw_audit_day_id_fkey"
            columns: ["day_id"]
            isOneToOne: true
            referencedRelation: "attendance_days"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_draw_undo_log: {
        Row: {
          algorithm: string | null
          attendance_date: string
          day_id: string
          drawn_at: string | null
          eligible_count: number | null
          eligible_fingerprint: string | null
          id: string
          order_fingerprint: string | null
          performed_by: string | null
          undone_at: string
          undone_by: string | null
        }
        Insert: {
          algorithm?: string | null
          attendance_date: string
          day_id: string
          drawn_at?: string | null
          eligible_count?: number | null
          eligible_fingerprint?: string | null
          id?: string
          order_fingerprint?: string | null
          performed_by?: string | null
          undone_at?: string
          undone_by?: string | null
        }
        Update: {
          algorithm?: string | null
          attendance_date?: string
          day_id?: string
          drawn_at?: string | null
          eligible_count?: number | null
          eligible_fingerprint?: string | null
          id?: string
          order_fingerprint?: string | null
          performed_by?: string | null
          undone_at?: string
          undone_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attendance_draw_undo_log_day_id_fkey"
            columns: ["day_id"]
            isOneToOne: false
            referencedRelation: "attendance_days"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_entries: {
        Row: {
          broker_id: string
          day_id: string
          draw_order: number | null
          id: string
          status: Database["public"]["Enums"]["attendance_status"]
          updated_at: string
        }
        Insert: {
          broker_id: string
          day_id: string
          draw_order?: number | null
          id?: string
          status?: Database["public"]["Enums"]["attendance_status"]
          updated_at?: string
        }
        Update: {
          broker_id?: string
          day_id?: string
          draw_order?: number | null
          id?: string
          status?: Database["public"]["Enums"]["attendance_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_entries_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_entries_day_id_fkey"
            columns: ["day_id"]
            isOneToOne: false
            referencedRelation: "attendance_days"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_live_snapshot: {
        Row: {
          attendance_date: string
          broker_name: string
          draw_order: number | null
          drawn_at: string | null
          entry_id: string
          photo_url: string | null
          status: Database["public"]["Enums"]["attendance_status"]
          updated_at: string
        }
        Insert: {
          attendance_date: string
          broker_name: string
          draw_order?: number | null
          drawn_at?: string | null
          entry_id: string
          photo_url?: string | null
          status?: Database["public"]["Enums"]["attendance_status"]
          updated_at?: string
        }
        Update: {
          attendance_date?: string
          broker_name?: string
          draw_order?: number | null
          drawn_at?: string | null
          entry_id?: string
          photo_url?: string | null
          status?: Database["public"]["Enums"]["attendance_status"]
          updated_at?: string
        }
        Relationships: []
      }
      attendance_status_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          entry_id: string
          event_kind: string
          id: string
          status: Database["public"]["Enums"]["attendance_status"]
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          entry_id: string
          event_kind?: string
          id?: string
          status: Database["public"]["Enums"]["attendance_status"]
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          entry_id?: string
          event_kind?: string
          id?: string
          status?: Database["public"]["Enums"]["attendance_status"]
        }
        Relationships: [
          {
            foreignKeyName: "attendance_status_history_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "attendance_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_status_requests: {
        Row: {
          broker_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision: string
          decision_note: string | null
          desired_status: Database["public"]["Enums"]["attendance_status"]
          entry_id: string
          id: string
          previous_status: Database["public"]["Enums"]["attendance_status"]
          requested_by: string
        }
        Insert: {
          broker_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision?: string
          decision_note?: string | null
          desired_status: Database["public"]["Enums"]["attendance_status"]
          entry_id: string
          id?: string
          previous_status: Database["public"]["Enums"]["attendance_status"]
          requested_by: string
        }
        Update: {
          broker_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision?: string
          decision_note?: string | null
          desired_status?: Database["public"]["Enums"]["attendance_status"]
          entry_id?: string
          id?: string
          previous_status?: Database["public"]["Enums"]["attendance_status"]
          requested_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_status_requests_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_status_requests_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "attendance_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      broker_duty_prefs: {
        Row: {
          broker_id: string
          color: string | null
          max_consecutive_days: number | null
          max_per_week: number | null
          preferred_shift: string
          updated_at: string
        }
        Insert: {
          broker_id: string
          color?: string | null
          max_consecutive_days?: number | null
          max_per_week?: number | null
          preferred_shift?: string
          updated_at?: string
        }
        Update: {
          broker_id?: string
          color?: string | null
          max_consecutive_days?: number | null
          max_per_week?: number | null
          preferred_shift?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "broker_duty_prefs_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: true
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      broker_lead_integrations: {
        Row: {
          account_email: string | null
          broker_id: string
          created_at: string
          enabled: boolean
          id: string
          last_error: string | null
          last_received_at: string | null
          received_count: number
          secret_hash: string | null
          source: string
          updated_at: string
        }
        Insert: {
          account_email?: string | null
          broker_id: string
          created_at?: string
          enabled?: boolean
          id?: string
          last_error?: string | null
          last_received_at?: string | null
          received_count?: number
          secret_hash?: string | null
          source: string
          updated_at?: string
        }
        Update: {
          account_email?: string | null
          broker_id?: string
          created_at?: string
          enabled?: boolean
          id?: string
          last_error?: string | null
          last_received_at?: string | null
          received_count?: number
          secret_hash?: string | null
          source?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "broker_lead_integrations_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      broker_private_details: {
        Row: {
          address_city: string | null
          address_complement: string | null
          address_neighborhood: string | null
          address_number: string | null
          address_state: string | null
          address_street: string | null
          address_zip: string | null
          bank_account: string | null
          bank_agency: string | null
          bank_cpf: string | null
          bank_name: string | null
          birth_date: string | null
          broker_id: string
          created_at: string
          creci_document_data_url: string | null
          creci_document_mime: string | null
          creci_document_name: string | null
          creci_document_year: number | null
          instagram: string | null
          phone_primary: string
          phone_secondary: string | null
          updated_at: string
        }
        Insert: {
          address_city?: string | null
          address_complement?: string | null
          address_neighborhood?: string | null
          address_number?: string | null
          address_state?: string | null
          address_street?: string | null
          address_zip?: string | null
          bank_account?: string | null
          bank_agency?: string | null
          bank_cpf?: string | null
          bank_name?: string | null
          birth_date?: string | null
          broker_id: string
          created_at?: string
          creci_document_data_url?: string | null
          creci_document_mime?: string | null
          creci_document_name?: string | null
          creci_document_year?: number | null
          instagram?: string | null
          phone_primary: string
          phone_secondary?: string | null
          updated_at?: string
        }
        Update: {
          address_city?: string | null
          address_complement?: string | null
          address_neighborhood?: string | null
          address_number?: string | null
          address_state?: string | null
          address_street?: string | null
          address_zip?: string | null
          bank_account?: string | null
          bank_agency?: string | null
          bank_cpf?: string | null
          bank_name?: string | null
          birth_date?: string | null
          broker_id?: string
          created_at?: string
          creci_document_data_url?: string | null
          creci_document_mime?: string | null
          creci_document_name?: string | null
          creci_document_year?: number | null
          instagram?: string | null
          phone_primary?: string
          phone_secondary?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "broker_private_details_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: true
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      broker_signature_links: {
        Row: {
          broker_id: string
          created_at: string
          created_by: string
          expires_at: string
          id: string
          short_code: string
          status: string
          submitted_at: string | null
        }
        Insert: {
          broker_id: string
          created_at?: string
          created_by: string
          expires_at?: string
          id?: string
          short_code: string
          status?: string
          submitted_at?: string | null
        }
        Update: {
          broker_id?: string
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          short_code?: string
          status?: string
          submitted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "broker_signature_links_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      broker_style_profiles: {
        Row: {
          broker_id: string
          conversations: number
          messages: number
          metrics: Json
          samples: string[]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          broker_id: string
          conversations?: number
          messages?: number
          metrics?: Json
          samples?: string[]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          broker_id?: string
          conversations?: number
          messages?: number
          metrics?: Json
          samples?: string[]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "broker_style_profiles_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: true
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      broker_unavailability: {
        Row: {
          broker_id: string
          created_at: string
          created_by: string | null
          date_from: string | null
          date_to: string | null
          id: string
          kind: string
          shift: string
          weekday: number | null
        }
        Insert: {
          broker_id: string
          created_at?: string
          created_by?: string | null
          date_from?: string | null
          date_to?: string | null
          id?: string
          kind: string
          shift?: string
          weekday?: number | null
        }
        Update: {
          broker_id?: string
          created_at?: string
          created_by?: string | null
          date_from?: string | null
          date_to?: string | null
          id?: string
          kind?: string
          shift?: string
          weekday?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "broker_unavailability_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      brokers: {
        Row: {
          active: boolean
          archived_at: string | null
          authorization_signature_path: string | null
          authorization_signature_updated_at: string | null
          created_at: string
          creci: string | null
          email: string | null
          id: string
          name: string
          phone: string | null
          photo_url: string | null
          role_title: string | null
          source_avatar_file: string | null
          source_created_at: string | null
          source_id: string | null
          source_system: string | null
          source_updated_at: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          archived_at?: string | null
          authorization_signature_path?: string | null
          authorization_signature_updated_at?: string | null
          created_at?: string
          creci?: string | null
          email?: string | null
          id?: string
          name: string
          phone?: string | null
          photo_url?: string | null
          role_title?: string | null
          source_avatar_file?: string | null
          source_created_at?: string | null
          source_id?: string | null
          source_system?: string | null
          source_updated_at?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          archived_at?: string | null
          authorization_signature_path?: string | null
          authorization_signature_updated_at?: string | null
          created_at?: string
          creci?: string | null
          email?: string | null
          id?: string
          name?: string
          phone?: string | null
          photo_url?: string | null
          role_title?: string | null
          source_avatar_file?: string | null
          source_created_at?: string | null
          source_id?: string | null
          source_system?: string | null
          source_updated_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      capture_approval_audit: {
        Row: {
          actor_role: string | null
          actor_user_id: string | null
          capture_id: string
          created_at: string
          event: string
          from_status: string | null
          id: string
          reason: string | null
          to_status: string
        }
        Insert: {
          actor_role?: string | null
          actor_user_id?: string | null
          capture_id: string
          created_at?: string
          event: string
          from_status?: string | null
          id?: string
          reason?: string | null
          to_status: string
        }
        Update: {
          actor_role?: string | null
          actor_user_id?: string | null
          capture_id?: string
          created_at?: string
          event?: string
          from_status?: string | null
          id?: string
          reason?: string | null
          to_status?: string
        }
        Relationships: []
      }
      capture_authorization_links: {
        Row: {
          assigned_property_code: string | null
          co_broker_ids: string[] | null
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          owner_conflict: boolean
          owner_id: string | null
          public_code: string | null
          seller_broker_id: string | null
          seller_name: string
          status: string
          submitted_at: string | null
        }
        Insert: {
          assigned_property_code?: string | null
          co_broker_ids?: string[] | null
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          owner_conflict?: boolean
          owner_id?: string | null
          public_code?: string | null
          seller_broker_id?: string | null
          seller_name: string
          status?: string
          submitted_at?: string | null
        }
        Update: {
          assigned_property_code?: string | null
          co_broker_ids?: string[] | null
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          owner_conflict?: boolean
          owner_id?: string | null
          public_code?: string | null
          seller_broker_id?: string | null
          seller_name?: string
          status?: string
          submitted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "capture_authorization_links_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "capture_owners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "capture_authorization_links_seller_broker_id_fkey"
            columns: ["seller_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      capture_authorization_submissions: {
        Row: {
          accepts_financing: boolean
          averbado: boolean
          condominium_value: number | null
          exclusive: boolean
          exclusivity_days: number | null
          id: string
          iptu_code: string
          iptu_value: number
          link_id: string
          owner_city: string
          owner_complement: string | null
          owner_cpf: string
          owner_email: string
          owner_name: string
          owner_neighborhood: string
          owner_number: string
          owner_phone: string
          owner_rg: string
          owner_state: string
          owner_street: string
          owner_zip: string
          property_city: string
          property_complement: string | null
          property_neighborhood: string
          property_number: string
          property_state: string
          property_street: string
          property_value: number
          property_zip: string
          registry_number: string
          selfie_data_url: string
          signature_data_url: string
          submitted_at: string
        }
        Insert: {
          accepts_financing?: boolean
          averbado?: boolean
          condominium_value?: number | null
          exclusive?: boolean
          exclusivity_days?: number | null
          id?: string
          iptu_code: string
          iptu_value: number
          link_id: string
          owner_city: string
          owner_complement?: string | null
          owner_cpf: string
          owner_email: string
          owner_name: string
          owner_neighborhood: string
          owner_number: string
          owner_phone: string
          owner_rg: string
          owner_state: string
          owner_street: string
          owner_zip: string
          property_city: string
          property_complement?: string | null
          property_neighborhood: string
          property_number: string
          property_state: string
          property_street: string
          property_value: number
          property_zip: string
          registry_number: string
          selfie_data_url: string
          signature_data_url: string
          submitted_at?: string
        }
        Update: {
          accepts_financing?: boolean
          averbado?: boolean
          condominium_value?: number | null
          exclusive?: boolean
          exclusivity_days?: number | null
          id?: string
          iptu_code?: string
          iptu_value?: number
          link_id?: string
          owner_city?: string
          owner_complement?: string | null
          owner_cpf?: string
          owner_email?: string
          owner_name?: string
          owner_neighborhood?: string
          owner_number?: string
          owner_phone?: string
          owner_rg?: string
          owner_state?: string
          owner_street?: string
          owner_zip?: string
          property_city?: string
          property_complement?: string | null
          property_neighborhood?: string
          property_number?: string
          property_state?: string
          property_street?: string
          property_value?: number
          property_zip?: string
          registry_number?: string
          selfie_data_url?: string
          signature_data_url?: string
          submitted_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "capture_authorization_submissions_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: true
            referencedRelation: "capture_authorization_links"
            referencedColumns: ["id"]
          },
        ]
      }
      capture_owner_access: {
        Row: {
          broker_id: string
          capture_id: string
          created_at: string
          granted_by: string | null
        }
        Insert: {
          broker_id: string
          capture_id: string
          created_at?: string
          granted_by?: string | null
        }
        Update: {
          broker_id?: string
          capture_id?: string
          created_at?: string
          granted_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "capture_owner_access_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "capture_owner_access_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: false
            referencedRelation: "property_captures"
            referencedColumns: ["id"]
          },
        ]
      }
      capture_owner_access_log: {
        Row: {
          action: string
          actor: string | null
          at: string
          capture_id: string
          file_id: string | null
          id: string
        }
        Insert: {
          action: string
          actor?: string | null
          at?: string
          capture_id: string
          file_id?: string | null
          id?: string
        }
        Update: {
          action?: string
          actor?: string | null
          at?: string
          capture_id?: string
          file_id?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "capture_owner_access_log_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: false
            referencedRelation: "property_captures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "capture_owner_access_log_file_id_fkey"
            columns: ["file_id"]
            isOneToOne: false
            referencedRelation: "capture_owner_files"
            referencedColumns: ["id"]
          },
        ]
      }
      capture_owner_files: {
        Row: {
          capture_id: string
          created_at: string
          doc_type: string
          file_name: string
          id: string
          mime_type: string | null
          size_bytes: number
          storage_path: string
          uploaded_by: string | null
        }
        Insert: {
          capture_id: string
          created_at?: string
          doc_type: string
          file_name: string
          id?: string
          mime_type?: string | null
          size_bytes?: number
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          capture_id?: string
          created_at?: string
          doc_type?: string
          file_name?: string
          id?: string
          mime_type?: string | null
          size_bytes?: number
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "capture_owner_files_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: false
            referencedRelation: "property_captures"
            referencedColumns: ["id"]
          },
        ]
      }
      capture_owner_private: {
        Row: {
          capture_id: string
          consent_date: string | null
          consent_type: string | null
          cpf_enc: string | null
          cpf_last3: string | null
          created_at: string
          created_by: string | null
          full_name: string | null
          marital_status: string | null
          phone: string | null
          rg_enc: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          capture_id: string
          consent_date?: string | null
          consent_type?: string | null
          cpf_enc?: string | null
          cpf_last3?: string | null
          created_at?: string
          created_by?: string | null
          full_name?: string | null
          marital_status?: string | null
          phone?: string | null
          rg_enc?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          capture_id?: string
          consent_date?: string | null
          consent_type?: string | null
          cpf_enc?: string | null
          cpf_last3?: string | null
          created_at?: string
          created_by?: string | null
          full_name?: string | null
          marital_status?: string | null
          phone?: string | null
          rg_enc?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "capture_owner_private_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: true
            referencedRelation: "property_captures"
            referencedColumns: ["id"]
          },
        ]
      }
      capture_owners: {
        Row: {
          address_city: string | null
          address_complement: string | null
          address_neighborhood: string | null
          address_number: string | null
          address_state: string | null
          address_street: string | null
          address_zip: string | null
          cpf_normalized: string
          email: string | null
          first_registered_at: string
          full_name: string
          id: string
          last_registered_at: string
          phone: string | null
          rg: string | null
        }
        Insert: {
          address_city?: string | null
          address_complement?: string | null
          address_neighborhood?: string | null
          address_number?: string | null
          address_state?: string | null
          address_street?: string | null
          address_zip?: string | null
          cpf_normalized: string
          email?: string | null
          first_registered_at?: string
          full_name: string
          id?: string
          last_registered_at?: string
          phone?: string | null
          rg?: string | null
        }
        Update: {
          address_city?: string | null
          address_complement?: string | null
          address_neighborhood?: string | null
          address_number?: string | null
          address_state?: string | null
          address_street?: string | null
          address_zip?: string | null
          cpf_normalized?: string
          email?: string | null
          first_registered_at?: string
          full_name?: string
          id?: string
          last_registered_at?: string
          phone?: string | null
          rg?: string | null
        }
        Relationships: []
      }
      certificate_dossiers: {
        Row: {
          broker_id: string | null
          created_at: string
          created_by: string | null
          id: string
          municipal_registration: string | null
          notes: string | null
          property_address: string | null
          property_code: string | null
          proposal_id: string | null
          registry_number: string | null
          registry_office: string | null
          sale_id: string | null
          title: string
          updated_at: string
        }
        Insert: {
          broker_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          municipal_registration?: string | null
          notes?: string | null
          property_address?: string | null
          property_code?: string | null
          proposal_id?: string | null
          registry_number?: string | null
          registry_office?: string | null
          sale_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          broker_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          municipal_registration?: string | null
          notes?: string | null
          property_address?: string | null
          property_code?: string | null
          proposal_id?: string | null
          registry_number?: string | null
          registry_office?: string | null
          sale_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "certificate_dossiers_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_dossiers_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "purchase_proposals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_dossiers_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_dossiers_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "team_sales"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate_fetch_log: {
        Row: {
          api_code: number | null
          billable: boolean
          cert_key: string
          created_at: string
          detail: string | null
          dossier_id: string | null
          id: string
          item_id: string | null
          outcome: string | null
          parsed: Json | null
          price: number | null
          receipt_url: string | null
          service: string
          user_id: string | null
        }
        Insert: {
          api_code?: number | null
          billable?: boolean
          cert_key: string
          created_at?: string
          detail?: string | null
          dossier_id?: string | null
          id?: string
          item_id?: string | null
          outcome?: string | null
          parsed?: Json | null
          price?: number | null
          receipt_url?: string | null
          service: string
          user_id?: string | null
        }
        Update: {
          api_code?: number | null
          billable?: boolean
          cert_key?: string
          created_at?: string
          detail?: string | null
          dossier_id?: string | null
          id?: string
          item_id?: string | null
          outcome?: string | null
          parsed?: Json | null
          price?: number | null
          receipt_url?: string | null
          service?: string
          user_id?: string | null
        }
        Relationships: []
      }
      certificate_items: {
        Row: {
          auto_attempted_at: string | null
          auto_error: string | null
          auto_outcome: string | null
          auto_ref: string | null
          auto_summary: string | null
          cert_key: string
          created_at: string
          dossier_id: string
          file_name: string | null
          file_path: string | null
          file_size: number | null
          id: string
          issued_at: string | null
          notes: string | null
          party_id: string | null
          requested_at: string | null
          source: string
          status: string
          updated_at: string
          updated_by: string | null
          valid_until: string | null
        }
        Insert: {
          auto_attempted_at?: string | null
          auto_error?: string | null
          auto_outcome?: string | null
          auto_ref?: string | null
          auto_summary?: string | null
          cert_key: string
          created_at?: string
          dossier_id: string
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: string
          issued_at?: string | null
          notes?: string | null
          party_id?: string | null
          requested_at?: string | null
          source?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
          valid_until?: string | null
        }
        Update: {
          auto_attempted_at?: string | null
          auto_error?: string | null
          auto_outcome?: string | null
          auto_ref?: string | null
          auto_summary?: string | null
          cert_key?: string
          created_at?: string
          dossier_id?: string
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: string
          issued_at?: string | null
          notes?: string | null
          party_id?: string | null
          requested_at?: string | null
          source?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "certificate_items_dossier_id_fkey"
            columns: ["dossier_id"]
            isOneToOne: false
            referencedRelation: "certificate_dossiers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "certificate_items_party_id_fkey"
            columns: ["party_id"]
            isOneToOne: false
            referencedRelation: "certificate_parties"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate_parties: {
        Row: {
          birth_date: string | null
          created_at: string
          document: string | null
          dossier_id: string
          email: string | null
          father_name: string | null
          gender: string | null
          id: string
          kind: string
          mother_name: string | null
          name: string
          position: number
          rg: string | null
          role: string
          updated_at: string
        }
        Insert: {
          birth_date?: string | null
          created_at?: string
          document?: string | null
          dossier_id: string
          email?: string | null
          father_name?: string | null
          gender?: string | null
          id?: string
          kind?: string
          mother_name?: string | null
          name: string
          position?: number
          rg?: string | null
          role?: string
          updated_at?: string
        }
        Update: {
          birth_date?: string | null
          created_at?: string
          document?: string | null
          dossier_id?: string
          email?: string | null
          father_name?: string | null
          gender?: string | null
          id?: string
          kind?: string
          mother_name?: string | null
          name?: string
          position?: number
          rg?: string | null
          role?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "certificate_parties_dossier_id_fkey"
            columns: ["dossier_id"]
            isOneToOne: false
            referencedRelation: "certificate_dossiers"
            referencedColumns: ["id"]
          },
        ]
      }
      city_property_registry: {
        Row: {
          bairro: string | null
          bairro_busca_normalizado: string
          complemento: string | null
          inscricao: string
          inscricao_codigo: string
          logradouro: string | null
          logradouro_busca_normalizado: string
          numero: string | null
          numero_busca_digitos: string
          tipo_logradouro: string | null
          updated_at: string
        }
        Insert: {
          bairro?: string | null
          bairro_busca_normalizado?: string
          complemento?: string | null
          inscricao: string
          inscricao_codigo?: string
          logradouro?: string | null
          logradouro_busca_normalizado?: string
          numero?: string | null
          numero_busca_digitos?: string
          tipo_logradouro?: string | null
          updated_at?: string
        }
        Update: {
          bairro?: string | null
          bairro_busca_normalizado?: string
          complemento?: string | null
          inscricao?: string
          inscricao_codigo?: string
          logradouro?: string | null
          logradouro_busca_normalizado?: string
          numero?: string | null
          numero_busca_digitos?: string
          tipo_logradouro?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      city_property_streets: {
        Row: {
          name: string
        }
        Insert: {
          name: string
        }
        Update: {
          name?: string
        }
        Relationships: []
      }
      company_monthly_goals: {
        Row: {
          capture_value_target: number
          captures_target: number
          created_at: string
          id: string
          month: number
          sales_target: number
          updated_at: string
          vgv_target: number
          year: number
        }
        Insert: {
          capture_value_target?: number
          captures_target?: number
          created_at?: string
          id?: string
          month: number
          sales_target?: number
          updated_at?: string
          vgv_target?: number
          year: number
        }
        Update: {
          capture_value_target?: number
          captures_target?: number
          created_at?: string
          id?: string
          month?: number
          sales_target?: number
          updated_at?: string
          vgv_target?: number
          year?: number
        }
        Relationships: []
      }
      company_rules: {
        Row: {
          body: string
          created_at: string
          id: string
          position: number
          title: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          body?: string
          created_at?: string
          id?: string
          position?: number
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          position?: number
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      coordination_assignment_audit: {
        Row: {
          actor: string | null
          changed_at: string
          id: string
          next_broker_id: string | null
          previous_broker_id: string | null
          source: string
          source_id: string
        }
        Insert: {
          actor?: string | null
          changed_at?: string
          id?: string
          next_broker_id?: string | null
          previous_broker_id?: string | null
          source: string
          source_id: string
        }
        Update: {
          actor?: string | null
          changed_at?: string
          id?: string
          next_broker_id?: string | null
          previous_broker_id?: string | null
          source?: string
          source_id?: string
        }
        Relationships: []
      }
      developer_access: {
        Row: {
          base_admin: boolean
          created_at: string
          mode_on: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          base_admin?: boolean
          created_at?: string
          mode_on?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          base_admin?: boolean
          created_at?: string
          mode_on?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      document_files: {
        Row: {
          created_at: string
          id: string
          mime_type: string | null
          name: string
          size_bytes: number
          storage_path: string
          uploaded_by: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          mime_type?: string | null
          name: string
          size_bytes?: number
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          mime_type?: string | null
          name?: string
          size_bytes?: number
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: []
      }
      duty_attendance_entries: {
        Row: {
          attended_at: string
          client_label: string | null
          created_at: string
          created_by: string
          id: string
          interest: string | null
          notes: string | null
          report_id: string
          updated_at: string
        }
        Insert: {
          attended_at?: string
          client_label?: string | null
          created_at?: string
          created_by: string
          id?: string
          interest?: string | null
          notes?: string | null
          report_id: string
          updated_at?: string
        }
        Update: {
          attended_at?: string
          client_label?: string | null
          created_at?: string
          created_by?: string
          id?: string
          interest?: string | null
          notes?: string | null
          report_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "duty_attendance_entries_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "duty_attendance_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      duty_attendance_reports: {
        Row: {
          broker_id: string
          created_at: string
          created_by: string
          duty_date: string
          had_service: boolean
          id: string
          location_id: string
          notes: string | null
          schedule_id: string | null
          shift: string
          updated_at: string
        }
        Insert: {
          broker_id: string
          created_at?: string
          created_by: string
          duty_date: string
          had_service: boolean
          id?: string
          location_id: string
          notes?: string | null
          schedule_id?: string | null
          shift: string
          updated_at?: string
        }
        Update: {
          broker_id?: string
          created_at?: string
          created_by?: string
          duty_date?: string
          had_service?: boolean
          id?: string
          location_id?: string
          notes?: string | null
          schedule_id?: string | null
          shift?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "duty_attendance_reports_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "duty_attendance_reports_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "duty_schedules"
            referencedColumns: ["id"]
          },
        ]
      }
      duty_locations: {
        Row: {
          afternoon: string
          bg: string
          close_time: string | null
          created_at: string
          created_by: string | null
          fg: string
          id: string
          morning: string
          name: string
          sort: number
          updated_at: string
          weekdays: number[]
        }
        Insert: {
          afternoon?: string
          bg: string
          close_time?: string | null
          created_at?: string
          created_by?: string | null
          fg: string
          id: string
          morning?: string
          name: string
          sort?: number
          updated_at?: string
          weekdays?: number[]
        }
        Update: {
          afternoon?: string
          bg?: string
          close_time?: string | null
          created_at?: string
          created_by?: string | null
          fg?: string
          id?: string
          morning?: string
          name?: string
          sort?: number
          updated_at?: string
          weekdays?: number[]
        }
        Relationships: []
      }
      duty_schedules: {
        Row: {
          assignments: Json
          broker_ids: string[]
          colors: Json
          created_at: string
          created_by: string | null
          days: number
          id: string
          locations: Json
          start_date: string
          title: string
          updated_at: string
        }
        Insert: {
          assignments?: Json
          broker_ids?: string[]
          colors?: Json
          created_at?: string
          created_by?: string | null
          days: number
          id?: string
          locations?: Json
          start_date: string
          title: string
          updated_at?: string
        }
        Update: {
          assignments?: Json
          broker_ids?: string[]
          colors?: Json
          created_at?: string
          created_by?: string | null
          days?: number
          id?: string
          locations?: Json
          start_date?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      esign_attachments: {
        Row: {
          created_at: string
          data_base64: string
          document_id: string
          field_id: string | null
          id: string
          mime: string
          name: string
          sha256: string
          signer_id: string
          size_bytes: number
        }
        Insert: {
          created_at?: string
          data_base64: string
          document_id: string
          field_id?: string | null
          id?: string
          mime: string
          name: string
          sha256: string
          signer_id: string
          size_bytes?: number
        }
        Update: {
          created_at?: string
          data_base64?: string
          document_id?: string
          field_id?: string | null
          id?: string
          mime?: string
          name?: string
          sha256?: string
          signer_id?: string
          size_bytes?: number
        }
        Relationships: [
          {
            foreignKeyName: "esign_attachments_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "esign_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esign_attachments_field_id_fkey"
            columns: ["field_id"]
            isOneToOne: false
            referencedRelation: "esign_fields"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esign_attachments_signer_id_fkey"
            columns: ["signer_id"]
            isOneToOne: false
            referencedRelation: "esign_signers"
            referencedColumns: ["id"]
          },
        ]
      }
      esign_documents: {
        Row: {
          cancel_reason: string | null
          cancelled_at: string | null
          completed_at: string | null
          created_at: string
          created_by: string
          doc_type: string
          expires_at: string | null
          final_sha256: string | null
          id: string
          message: string | null
          original_sha256: string
          page_count: number
          require_rubrica: boolean
          signing_order: boolean
          status: string
          title: string
          verification_code: string
        }
        Insert: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string
          doc_type?: string
          expires_at?: string | null
          final_sha256?: string | null
          id?: string
          message?: string | null
          original_sha256: string
          page_count?: number
          require_rubrica?: boolean
          signing_order?: boolean
          status?: string
          title: string
          verification_code: string
        }
        Update: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string
          doc_type?: string
          expires_at?: string | null
          final_sha256?: string | null
          id?: string
          message?: string | null
          original_sha256?: string
          page_count?: number
          require_rubrica?: boolean
          signing_order?: boolean
          status?: string
          title?: string
          verification_code?: string
        }
        Relationships: []
      }
      esign_events: {
        Row: {
          created_at: string
          document_id: string
          event: string
          hash: string
          id: number
          ip: string | null
          meta: Json
          prev_hash: string
          signer_id: string | null
          user_agent: string | null
        }
        Insert: {
          created_at?: string
          document_id: string
          event: string
          hash?: string
          id?: number
          ip?: string | null
          meta?: Json
          prev_hash?: string
          signer_id?: string | null
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          document_id?: string
          event?: string
          hash?: string
          id?: number
          ip?: string | null
          meta?: Json
          prev_hash?: string
          signer_id?: string | null
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esign_events_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "esign_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esign_events_signer_id_fkey"
            columns: ["signer_id"]
            isOneToOne: false
            referencedRelation: "esign_signers"
            referencedColumns: ["id"]
          },
        ]
      }
      esign_fields: {
        Row: {
          created_at: string
          document_id: string
          filled_at: string | null
          h: number
          id: string
          label: string | null
          options: Json
          page: number
          required: boolean
          signer_id: string
          type: string
          value: string | null
          w: number
          x: number
          y: number
        }
        Insert: {
          created_at?: string
          document_id: string
          filled_at?: string | null
          h: number
          id?: string
          label?: string | null
          options?: Json
          page: number
          required?: boolean
          signer_id: string
          type: string
          value?: string | null
          w: number
          x: number
          y: number
        }
        Update: {
          created_at?: string
          document_id?: string
          filled_at?: string | null
          h?: number
          id?: string
          label?: string | null
          options?: Json
          page?: number
          required?: boolean
          signer_id?: string
          type?: string
          value?: string | null
          w?: number
          x?: number
          y?: number
        }
        Relationships: [
          {
            foreignKeyName: "esign_fields_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "esign_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esign_fields_signer_id_fkey"
            columns: ["signer_id"]
            isOneToOne: false
            referencedRelation: "esign_signers"
            referencedColumns: ["id"]
          },
        ]
      }
      esign_files: {
        Row: {
          created_at: string
          data_base64: string
          document_id: string
          kind: string
          sha256: string
        }
        Insert: {
          created_at?: string
          data_base64: string
          document_id: string
          kind: string
          sha256: string
        }
        Update: {
          created_at?: string
          data_base64?: string
          document_id?: string
          kind?: string
          sha256?: string
        }
        Relationships: [
          {
            foreignKeyName: "esign_files_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "esign_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      esign_signers: {
        Row: {
          access_code_hash: string
          allow_attachments: boolean
          attachments_required: number
          consent_text: string | null
          cpf: string
          created_at: string
          doc_back: string | null
          doc_front: string | null
          document_id: string
          email: string | null
          failed_attempts: number
          geo: Json | null
          id: string
          ip: string | null
          kind: string
          locked_until: string | null
          name: string
          order_index: number
          phone: string | null
          refuse_reason: string | null
          refused_at: string | null
          require_document: boolean
          require_selfie: boolean
          role: string
          rubrica_png: string | null
          selfie_jpg: string | null
          signature_png: string | null
          signed_at: string | null
          signer_hash: string | null
          status: string
          token_hash: string
          user_agent: string | null
          viewed_at: string | null
        }
        Insert: {
          access_code_hash: string
          allow_attachments?: boolean
          attachments_required?: number
          consent_text?: string | null
          cpf: string
          created_at?: string
          doc_back?: string | null
          doc_front?: string | null
          document_id: string
          email?: string | null
          failed_attempts?: number
          geo?: Json | null
          id?: string
          ip?: string | null
          kind?: string
          locked_until?: string | null
          name: string
          order_index?: number
          phone?: string | null
          refuse_reason?: string | null
          refused_at?: string | null
          require_document?: boolean
          require_selfie?: boolean
          role?: string
          rubrica_png?: string | null
          selfie_jpg?: string | null
          signature_png?: string | null
          signed_at?: string | null
          signer_hash?: string | null
          status?: string
          token_hash: string
          user_agent?: string | null
          viewed_at?: string | null
        }
        Update: {
          access_code_hash?: string
          allow_attachments?: boolean
          attachments_required?: number
          consent_text?: string | null
          cpf?: string
          created_at?: string
          doc_back?: string | null
          doc_front?: string | null
          document_id?: string
          email?: string | null
          failed_attempts?: number
          geo?: Json | null
          id?: string
          ip?: string | null
          kind?: string
          locked_until?: string | null
          name?: string
          order_index?: number
          phone?: string | null
          refuse_reason?: string | null
          refused_at?: string | null
          require_document?: boolean
          require_selfie?: boolean
          role?: string
          rubrica_png?: string | null
          selfie_jpg?: string | null
          signature_png?: string | null
          signed_at?: string | null
          signer_hash?: string | null
          status?: string
          token_hash?: string
          user_agent?: string | null
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esign_signers_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "esign_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      esign_templates: {
        Row: {
          created_at: string
          created_by: string
          description: string | null
          doc_type: string
          fields: Json
          file_base64: string
          id: string
          name: string
          page_count: number
          recipients: Json
          require_rubrica: boolean
          sha256: string
          signing_order: boolean
        }
        Insert: {
          created_at?: string
          created_by?: string
          description?: string | null
          doc_type?: string
          fields?: Json
          file_base64: string
          id?: string
          name: string
          page_count?: number
          recipients?: Json
          require_rubrica?: boolean
          sha256: string
          signing_order?: boolean
        }
        Update: {
          created_at?: string
          created_by?: string
          description?: string | null
          doc_type?: string
          fields?: Json
          file_base64?: string
          id?: string
          name?: string
          page_count?: number
          recipients?: Json
          require_rubrica?: boolean
          sha256?: string
          signing_order?: boolean
        }
        Relationships: []
      }
      esign_verify_misses: {
        Row: {
          bucket: string
          hits: number
          ip: string
        }
        Insert: {
          bucket: string
          hits?: number
          ip: string
        }
        Update: {
          bucket?: string
          hits?: number
          ip?: string
        }
        Relationships: []
      }
      festa_champions_alerts: {
        Row: {
          broker_id: string
          campaign_id: string
          delivered_at: string
          evidence: Json
          id: string
          kind: string
          recipient_user_id: string
        }
        Insert: {
          broker_id: string
          campaign_id: string
          delivered_at?: string
          evidence: Json
          id?: string
          kind: string
          recipient_user_id: string
        }
        Update: {
          broker_id?: string
          campaign_id?: string
          delivered_at?: string
          evidence?: Json
          id?: string
          kind?: string
          recipient_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "festa_champions_alerts_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "festa_champions_alerts_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "festa_champions_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      festa_champions_campaigns: {
        Row: {
          active: boolean
          created_at: string
          created_by: string
          ends_on: string
          id: string
          starts_on: string
          title: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          created_by: string
          ends_on: string
          id?: string
          starts_on: string
          title?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string
          ends_on?: string
          id?: string
          starts_on?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      financial_expenses: {
        Row: {
          amount: number
          category: string
          created_at: string
          created_by: string | null
          description: string
          expense_date: string
          id: string
          notes: string | null
          updated_at: string
        }
        Insert: {
          amount: number
          category: string
          created_at?: string
          created_by?: string | null
          description: string
          expense_date?: string
          id?: string
          notes?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          expense_date?: string
          id?: string
          notes?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      financial_participant_allocations: {
        Row: {
          amount: number
          broker_id: string
          payment_id: string
          role: string
          sale_id: string
        }
        Insert: {
          amount: number
          broker_id: string
          payment_id: string
          role: string
          sale_id: string
        }
        Update: {
          amount?: number
          broker_id?: string
          payment_id?: string
          role?: string
          sale_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "financial_participant_allocations_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_participant_allocations_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "financial_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_participant_allocations_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_participant_allocations_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "team_sales"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_payment_events: {
        Row: {
          action: string
          actor: string | null
          actor_role: string | null
          at: string
          id: string
          payment_id: string | null
          sale_id: string | null
        }
        Insert: {
          action: string
          actor?: string | null
          actor_role?: string | null
          at?: string
          id?: string
          payment_id?: string | null
          sale_id?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          actor_role?: string | null
          at?: string
          id?: string
          payment_id?: string | null
          sale_id?: string | null
        }
        Relationships: []
      }
      financial_payment_resets: {
        Row: {
          brokerage_commission_amount: number
          brokerage_commission_pct: number
          captor_amount: number
          captor_amount_2: number
          captor_broker_2_id: string | null
          captor_broker_id: string
          captor_share_pct: number
          company_net_amount: number
          created_at: string
          id: string
          manager_amount: number
          manager_broker_id: string
          manager_share_pct: number
          original_payment_id: string
          previous_authorization_generated_at: string | null
          previous_paid_at: string | null
          previous_payment_status: string
          property_code: string
          reset_at: string
          reset_by: string | null
          sale_date: string
          sale_id: string
          sale_value: number
          seller_amount: number
          seller_amount_2: number
          seller_broker_2_id: string | null
          seller_broker_id: string
          seller_prize_amount: number
          seller_share_pct: number
        }
        Insert: {
          brokerage_commission_amount: number
          brokerage_commission_pct: number
          captor_amount: number
          captor_amount_2?: number
          captor_broker_2_id?: string | null
          captor_broker_id: string
          captor_share_pct: number
          company_net_amount: number
          created_at?: string
          id?: string
          manager_amount: number
          manager_broker_id: string
          manager_share_pct: number
          original_payment_id: string
          previous_authorization_generated_at?: string | null
          previous_paid_at?: string | null
          previous_payment_status: string
          property_code: string
          reset_at?: string
          reset_by?: string | null
          sale_date: string
          sale_id: string
          sale_value: number
          seller_amount: number
          seller_amount_2?: number
          seller_broker_2_id?: string | null
          seller_broker_id: string
          seller_prize_amount?: number
          seller_share_pct: number
        }
        Update: {
          brokerage_commission_amount?: number
          brokerage_commission_pct?: number
          captor_amount?: number
          captor_amount_2?: number
          captor_broker_2_id?: string | null
          captor_broker_id?: string
          captor_share_pct?: number
          company_net_amount?: number
          created_at?: string
          id?: string
          manager_amount?: number
          manager_broker_id?: string
          manager_share_pct?: number
          original_payment_id?: string
          previous_authorization_generated_at?: string | null
          previous_paid_at?: string | null
          previous_payment_status?: string
          property_code?: string
          reset_at?: string
          reset_by?: string | null
          sale_date?: string
          sale_id?: string
          sale_value?: number
          seller_amount?: number
          seller_amount_2?: number
          seller_broker_2_id?: string | null
          seller_broker_id?: string
          seller_prize_amount?: number
          seller_share_pct?: number
        }
        Relationships: [
          {
            foreignKeyName: "financial_payment_resets_captor_broker_2_id_fkey"
            columns: ["captor_broker_2_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_payment_resets_seller_broker_2_id_fkey"
            columns: ["seller_broker_2_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_payments: {
        Row: {
          authorization_generated_at: string
          authorization_generated_by: string | null
          brokerage_commission_amount: number
          brokerage_commission_pct: number
          captor_amount: number
          captor_amount_2: number
          captor_broker_2_id: string | null
          captor_broker_id: string
          captor_share_pct: number
          commission_received_at: string | null
          company_net_amount: number
          coordination_amount: number
          coordination_share_pct: number
          coordinator_broker_id: string | null
          created_at: string
          id: string
          manager_amount: number
          manager_broker_id: string
          manager_share_pct: number
          paid_at: string | null
          paid_by: string | null
          payment_status: string
          sale_id: string
          seller_amount: number
          seller_amount_2: number
          seller_broker_2_id: string | null
          seller_broker_id: string
          seller_prize_amount: number
          seller_share_pct: number
          signed_at: string | null
          signed_by: string | null
          updated_at: string
        }
        Insert: {
          authorization_generated_at?: string
          authorization_generated_by?: string | null
          brokerage_commission_amount: number
          brokerage_commission_pct: number
          captor_amount: number
          captor_amount_2?: number
          captor_broker_2_id?: string | null
          captor_broker_id: string
          captor_share_pct?: number
          commission_received_at?: string | null
          company_net_amount: number
          coordination_amount?: number
          coordination_share_pct?: number
          coordinator_broker_id?: string | null
          created_at?: string
          id?: string
          manager_amount: number
          manager_broker_id: string
          manager_share_pct?: number
          paid_at?: string | null
          paid_by?: string | null
          payment_status?: string
          sale_id: string
          seller_amount: number
          seller_amount_2?: number
          seller_broker_2_id?: string | null
          seller_broker_id: string
          seller_prize_amount?: number
          seller_share_pct?: number
          signed_at?: string | null
          signed_by?: string | null
          updated_at?: string
        }
        Update: {
          authorization_generated_at?: string
          authorization_generated_by?: string | null
          brokerage_commission_amount?: number
          brokerage_commission_pct?: number
          captor_amount?: number
          captor_amount_2?: number
          captor_broker_2_id?: string | null
          captor_broker_id?: string
          captor_share_pct?: number
          commission_received_at?: string | null
          company_net_amount?: number
          coordination_amount?: number
          coordination_share_pct?: number
          coordinator_broker_id?: string | null
          created_at?: string
          id?: string
          manager_amount?: number
          manager_broker_id?: string
          manager_share_pct?: number
          paid_at?: string | null
          paid_by?: string | null
          payment_status?: string
          sale_id?: string
          seller_amount?: number
          seller_amount_2?: number
          seller_broker_2_id?: string | null
          seller_broker_id?: string
          seller_prize_amount?: number
          seller_share_pct?: number
          signed_at?: string | null
          signed_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "financial_payments_captor_broker_2_id_fkey"
            columns: ["captor_broker_2_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_payments_captor_broker_id_fkey"
            columns: ["captor_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_payments_coordinator_broker_id_fkey"
            columns: ["coordinator_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_payments_manager_broker_id_fkey"
            columns: ["manager_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_payments_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_payments_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "team_sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_payments_seller_broker_2_id_fkey"
            columns: ["seller_broker_2_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_payments_seller_broker_id_fkey"
            columns: ["seller_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      generated_contracts: {
        Row: {
          amount: number
          contract_snapshot: Json | null
          contract_type: string
          generated_at: string
          generated_by: string | null
          id: string
          primary_party: string
          reference: string | null
          secondary_party: string
          title: string
        }
        Insert: {
          amount?: number
          contract_snapshot?: Json | null
          contract_type: string
          generated_at?: string
          generated_by?: string | null
          id?: string
          primary_party: string
          reference?: string | null
          secondary_party: string
          title: string
        }
        Update: {
          amount?: number
          contract_snapshot?: Json | null
          contract_type?: string
          generated_at?: string
          generated_by?: string | null
          id?: string
          primary_party?: string
          reference?: string | null
          secondary_party?: string
          title?: string
        }
        Relationships: []
      }
      goal_change_audit: {
        Row: {
          actor: string
          broker_id: string | null
          changed_at: string
          goal_month: number
          goal_year: number
          id: string
          new_value: Json
          previous_value: Json | null
          reason: string
          scope: string
        }
        Insert: {
          actor: string
          broker_id?: string | null
          changed_at?: string
          goal_month: number
          goal_year: number
          id?: string
          new_value: Json
          previous_value?: Json | null
          reason: string
          scope: string
        }
        Update: {
          actor?: string
          broker_id?: string | null
          changed_at?: string
          goal_month?: number
          goal_year?: number
          id?: string
          new_value?: Json
          previous_value?: Json | null
          reason?: string
          scope?: string
        }
        Relationships: []
      }
      itbi_portal_credentials: {
        Row: {
          cpf_encrypted: string
          created_at: string
          password_encrypted: string
          updated_at: string
          user_id: string
        }
        Insert: {
          cpf_encrypted: string
          created_at?: string
          password_encrypted: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cpf_encrypted?: string
          created_at?: string
          password_encrypted?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      lead_activities: {
        Row: {
          actor: string | null
          body: string | null
          created_at: string
          id: string
          kind: string
          lead_id: string
          occurred_at: string
        }
        Insert: {
          actor?: string | null
          body?: string | null
          created_at?: string
          id?: string
          kind: string
          lead_id: string
          occurred_at?: string
        }
        Update: {
          actor?: string | null
          body?: string | null
          created_at?: string
          id?: string
          kind?: string
          lead_id?: string
          occurred_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_activities_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_distribution_audit: {
        Row: {
          actor: string | null
          created_at: string
          followed_roulette: boolean
          from_broker_id: string | null
          id: string
          lead_id: string
          mode: string
          reason: string | null
          suggested_broker_id: string | null
          to_broker_id: string | null
        }
        Insert: {
          actor?: string | null
          created_at?: string
          followed_roulette: boolean
          from_broker_id?: string | null
          id?: string
          lead_id: string
          mode: string
          reason?: string | null
          suggested_broker_id?: string | null
          to_broker_id?: string | null
        }
        Update: {
          actor?: string | null
          created_at?: string
          followed_roulette?: boolean
          from_broker_id?: string | null
          id?: string
          lead_id?: string
          mode?: string
          reason?: string | null
          suggested_broker_id?: string | null
          to_broker_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_distribution_audit_from_broker_id_fkey"
            columns: ["from_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_distribution_audit_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_distribution_audit_suggested_broker_id_fkey"
            columns: ["suggested_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_distribution_audit_to_broker_id_fkey"
            columns: ["to_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_distribution_queue: {
        Row: {
          conversation_id: string | null
          created_at: string
          lead_id: string
          resolved_at: string | null
          status: string
          suggested_broker_id: string | null
          summary: string | null
        }
        Insert: {
          conversation_id?: string | null
          created_at?: string
          lead_id: string
          resolved_at?: string | null
          status?: string
          suggested_broker_id?: string | null
          summary?: string | null
        }
        Update: {
          conversation_id?: string | null
          created_at?: string
          lead_id?: string
          resolved_at?: string | null
          status?: string
          suggested_broker_id?: string | null
          summary?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_distribution_queue_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_distribution_queue_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: true
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_distribution_queue_suggested_broker_id_fkey"
            columns: ["suggested_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_document_extractions: {
        Row: {
          created_at: string
          created_by: string
          document_id: string
          error_message: string | null
          evidence: Json
          extracted_fields: Json
          lead_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          reviewed_fields: Json | null
          status: string
          target_type: string
          updated_at: string
          warnings: Json
        }
        Insert: {
          created_at?: string
          created_by: string
          document_id: string
          error_message?: string | null
          evidence?: Json
          extracted_fields?: Json
          lead_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewed_fields?: Json | null
          status?: string
          target_type: string
          updated_at?: string
          warnings?: Json
        }
        Update: {
          created_at?: string
          created_by?: string
          document_id?: string
          error_message?: string | null
          evidence?: Json
          extracted_fields?: Json
          lead_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewed_fields?: Json | null
          status?: string
          target_type?: string
          updated_at?: string
          warnings?: Json
        }
        Relationships: [
          {
            foreignKeyName: "lead_document_extractions_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: true
            referencedRelation: "lead_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_document_extractions_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_documents: {
        Row: {
          created_at: string
          file_name: string
          id: string
          kind: string
          lead_id: string
          sha256: string | null
          storage_path: string
          uploaded_by: string
        }
        Insert: {
          created_at?: string
          file_name: string
          id?: string
          kind: string
          lead_id: string
          sha256?: string | null
          storage_path: string
          uploaded_by?: string
        }
        Update: {
          created_at?: string
          file_name?: string
          id?: string
          kind?: string
          lead_id?: string
          sha256?: string | null
          storage_path?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_documents_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_integrations: {
        Row: {
          account_email: string | null
          enabled: boolean
          last_error: string | null
          last_received_at: string | null
          received_count: number
          secret_hash: string | null
          source: string
          updated_at: string
        }
        Insert: {
          account_email?: string | null
          enabled?: boolean
          last_error?: string | null
          last_received_at?: string | null
          received_count?: number
          secret_hash?: string | null
          source: string
          updated_at?: string
        }
        Update: {
          account_email?: string | null
          enabled?: boolean
          last_error?: string | null
          last_received_at?: string | null
          received_count?: number
          secret_hash?: string | null
          source?: string
          updated_at?: string
        }
        Relationships: []
      }
      lead_rental_proposals: {
        Row: {
          broker_id: string
          id: string
          lead_document_id: string
          lead_id: string
          offered_rent_value: number | null
          payment_terms: string | null
          property_code: string | null
          proposal_date: string | null
          reviewed_at: string
          reviewed_by: string
          status: string
          tenant_name: string | null
        }
        Insert: {
          broker_id: string
          id?: string
          lead_document_id: string
          lead_id: string
          offered_rent_value?: number | null
          payment_terms?: string | null
          property_code?: string | null
          proposal_date?: string | null
          reviewed_at?: string
          reviewed_by: string
          status?: string
          tenant_name?: string | null
        }
        Update: {
          broker_id?: string
          id?: string
          lead_document_id?: string
          lead_id?: string
          offered_rent_value?: number | null
          payment_terms?: string | null
          property_code?: string | null
          proposal_date?: string | null
          reviewed_at?: string
          reviewed_by?: string
          status?: string
          tenant_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_rental_proposals_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_rental_proposals_lead_document_id_fkey"
            columns: ["lead_document_id"]
            isOneToOne: true
            referencedRelation: "lead_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_rental_proposals_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_webhook_events: {
        Row: {
          broker_id: string | null
          created_at: string
          detail: string | null
          http_code: number | null
          id: string
          lead_id: string | null
          outcome: string
          source: string
        }
        Insert: {
          broker_id?: string | null
          created_at?: string
          detail?: string | null
          http_code?: number | null
          id?: string
          lead_id?: string | null
          outcome: string
          source: string
        }
        Update: {
          broker_id?: string | null
          created_at?: string
          detail?: string | null
          http_code?: number | null
          id?: string
          lead_id?: string | null
          outcome?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_webhook_events_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_webhook_events_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          archived_at: string | null
          archived_reason: string | null
          created_at: string
          created_by: string | null
          email: string | null
          external_id: string | null
          fifty_broker_ids: string[]
          first_contact_at: string | null
          id: string
          is_fifty: boolean
          last_activity_at: string
          lead_type: string | null
          message: string | null
          name: string
          next_action_at: string | null
          notes: string | null
          owner_broker_id: string | null
          phone: string | null
          property_code: string | null
          property_price: number | null
          property_title: string | null
          property_url: string | null
          proposal_status: string | null
          raw: Json | null
          source: string
          stage: string
          tags: string[]
          temperature: string | null
          transaction: string | null
          updated_at: string
          visit_at: string | null
          whatsapp_analysis: Json | null
        }
        Insert: {
          archived_at?: string | null
          archived_reason?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          external_id?: string | null
          fifty_broker_ids?: string[]
          first_contact_at?: string | null
          id?: string
          is_fifty?: boolean
          last_activity_at?: string
          lead_type?: string | null
          message?: string | null
          name?: string
          next_action_at?: string | null
          notes?: string | null
          owner_broker_id?: string | null
          phone?: string | null
          property_code?: string | null
          property_price?: number | null
          property_title?: string | null
          property_url?: string | null
          proposal_status?: string | null
          raw?: Json | null
          source?: string
          stage?: string
          tags?: string[]
          temperature?: string | null
          transaction?: string | null
          updated_at?: string
          visit_at?: string | null
          whatsapp_analysis?: Json | null
        }
        Update: {
          archived_at?: string | null
          archived_reason?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          external_id?: string | null
          fifty_broker_ids?: string[]
          first_contact_at?: string | null
          id?: string
          is_fifty?: boolean
          last_activity_at?: string
          lead_type?: string | null
          message?: string | null
          name?: string
          next_action_at?: string | null
          notes?: string | null
          owner_broker_id?: string | null
          phone?: string | null
          property_code?: string | null
          property_price?: number | null
          property_title?: string | null
          property_url?: string | null
          proposal_status?: string | null
          raw?: Json | null
          source?: string
          stage?: string
          tags?: string[]
          temperature?: string | null
          transaction?: string | null
          updated_at?: string
          visit_at?: string | null
          whatsapp_analysis?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_owner_broker_id_fkey"
            columns: ["owner_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      management_team_members: {
        Row: {
          broker_id: string
          created_at: string
          team_id: string
        }
        Insert: {
          broker_id: string
          created_at?: string
          team_id: string
        }
        Update: {
          broker_id?: string
          created_at?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "management_team_members_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: true
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "management_team_members_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "management_teams"
            referencedColumns: ["id"]
          },
        ]
      }
      management_teams: {
        Row: {
          active: boolean
          created_at: string
          id: string
          manager_broker_id: string | null
          name: string
          sub_manager_broker_id: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          manager_broker_id?: string | null
          name: string
          sub_manager_broker_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          manager_broker_id?: string | null
          name?: string
          sub_manager_broker_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "management_teams_manager_broker_id_fkey"
            columns: ["manager_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "management_teams_sub_manager_broker_id_fkey"
            columns: ["sub_manager_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      market_data_cache: {
        Row: {
          fetched_at: string
          key: string
          payload: Json
        }
        Insert: {
          fetched_at?: string
          key: string
          payload: Json
        }
        Update: {
          fetched_at?: string
          key?: string
          payload?: Json
        }
        Relationships: []
      }
      meeting_agenda_items: {
        Row: {
          agenda_id: string
          content: string
          created_at: string
          done: boolean
          id: string
          position: number
          updated_at: string
        }
        Insert: {
          agenda_id: string
          content: string
          created_at?: string
          done?: boolean
          id?: string
          position?: number
          updated_at?: string
        }
        Update: {
          agenda_id?: string
          content?: string
          created_at?: string
          done?: boolean
          id?: string
          position?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "meeting_agenda_items_agenda_id_fkey"
            columns: ["agenda_id"]
            isOneToOne: false
            referencedRelation: "meeting_agendas"
            referencedColumns: ["id"]
          },
        ]
      }
      meeting_agendas: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          location: string | null
          meeting_date: string
          meeting_time: string | null
          share_code: string
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          location?: string | null
          meeting_date?: string
          meeting_time?: string | null
          share_code?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          location?: string | null
          meeting_date?: string
          meeting_time?: string | null
          share_code?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      meeting_recording_files: {
        Row: {
          bytes: number
          created_at: string
          duration_seconds: number
          id: string
          idx: number
          kind: string
          path: string
          recording_id: string
          start_seconds: number
          transcript: Json | null
          transcript_error: string | null
          transcript_status: string
        }
        Insert: {
          bytes?: number
          created_at?: string
          duration_seconds?: number
          id?: string
          idx: number
          kind: string
          path: string
          recording_id: string
          start_seconds?: number
          transcript?: Json | null
          transcript_error?: string | null
          transcript_status?: string
        }
        Update: {
          bytes?: number
          created_at?: string
          duration_seconds?: number
          id?: string
          idx?: number
          kind?: string
          path?: string
          recording_id?: string
          start_seconds?: number
          transcript?: Json | null
          transcript_error?: string | null
          transcript_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "meeting_recording_files_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: false
            referencedRelation: "meeting_recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      meeting_recordings: {
        Row: {
          agenda_id: string
          analysis: Json | null
          analysis_error: string | null
          created_at: string
          created_by: string | null
          duration_seconds: number
          ended_at: string | null
          id: string
          live_text: string
          mime_type: string | null
          speakers: Json
          started_at: string
          status: string
          updated_at: string
        }
        Insert: {
          agenda_id: string
          analysis?: Json | null
          analysis_error?: string | null
          created_at?: string
          created_by?: string | null
          duration_seconds?: number
          ended_at?: string | null
          id?: string
          live_text?: string
          mime_type?: string | null
          speakers?: Json
          started_at?: string
          status?: string
          updated_at?: string
        }
        Update: {
          agenda_id?: string
          analysis?: Json | null
          analysis_error?: string | null
          created_at?: string
          created_by?: string | null
          duration_seconds?: number
          ended_at?: string | null
          id?: string
          live_text?: string
          mime_type?: string | null
          speakers?: Json
          started_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "meeting_recordings_agenda_id_fkey"
            columns: ["agenda_id"]
            isOneToOne: false
            referencedRelation: "meeting_agendas"
            referencedColumns: ["id"]
          },
        ]
      }
      monthly_goals: {
        Row: {
          broker_id: string
          capture_value_target: number
          captures_target: number
          created_at: string
          id: string
          month: number
          sales_target: number
          updated_at: string
          vgv_target: number
          year: number
        }
        Insert: {
          broker_id: string
          capture_value_target?: number
          captures_target?: number
          created_at?: string
          id?: string
          month: number
          sales_target?: number
          updated_at?: string
          vgv_target?: number
          year: number
        }
        Update: {
          broker_id?: string
          capture_value_target?: number
          captures_target?: number
          created_at?: string
          id?: string
          month?: number
          sales_target?: number
          updated_at?: string
          vgv_target?: number
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "monthly_goals_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      nicole_feedback: {
        Row: {
          correction: string | null
          created_at: string
          created_by: string | null
          example_anonymized: Json | null
          id: string
          message_id: string | null
          rating: string
          reason: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        Insert: {
          correction?: string | null
          created_at?: string
          created_by?: string | null
          example_anonymized?: Json | null
          id?: string
          message_id?: string | null
          rating: string
          reason?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          correction?: string | null
          created_at?: string
          created_by?: string | null
          example_anonymized?: Json | null
          id?: string
          message_id?: string | null
          rating?: string
          reason?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "nicole_feedback_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      opportunities: {
        Row: {
          active: boolean
          created_at: string
          description: string | null
          expires_at: string | null
          id: string
          prize_value: number
          property_code: string | null
          property_value: number
          title: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          description?: string | null
          expires_at?: string | null
          id?: string
          prize_value?: number
          property_code?: string | null
          property_value?: number
          title: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          description?: string | null
          expires_at?: string | null
          id?: string
          prize_value?: number
          property_code?: string | null
          property_value?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      password_reset_codes: {
        Row: {
          attempts: number
          code: string
          created_at: string
          expires_at: string
          id: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          attempts?: number
          code: string
          created_at?: string
          expires_at?: string
          id?: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          attempts?: number
          code?: string
          created_at?: string
          expires_at?: string
          id?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      personal_expenses: {
        Row: {
          amount: number
          category: string
          created_at: string
          created_by: string | null
          description: string
          expense_date: string
          id: string
          notes: string | null
          updated_at: string
        }
        Insert: {
          amount: number
          category: string
          created_at?: string
          created_by?: string | null
          description: string
          expense_date?: string
          id?: string
          notes?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          expense_date?: string
          id?: string
          notes?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      personal_incomes: {
        Row: {
          amount: number
          category: string
          created_at: string
          created_by: string | null
          description: string
          id: string
          income_date: string
          notes: string | null
          updated_at: string
        }
        Insert: {
          amount: number
          category: string
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          income_date?: string
          notes?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          income_date?: string
          notes?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          access_status: string
          approved: boolean
          approved_at: string | null
          approved_by: string | null
          assigned_role: string | null
          assistant_hidden: boolean
          assistant_muted: boolean
          avatar_url: string | null
          birth_date: string | null
          broker_id: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          reviewed_at: string | null
          reviewed_by: string | null
          theme_preference: string
        }
        Insert: {
          access_status?: string
          approved?: boolean
          approved_at?: string | null
          approved_by?: string | null
          assigned_role?: string | null
          assistant_hidden?: boolean
          assistant_muted?: boolean
          avatar_url?: string | null
          birth_date?: string | null
          broker_id?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          theme_preference?: string
        }
        Update: {
          access_status?: string
          approved?: boolean
          approved_at?: string | null
          approved_by?: string | null
          assigned_role?: string | null
          assistant_hidden?: boolean
          assistant_muted?: boolean
          avatar_url?: string | null
          birth_date?: string | null
          broker_id?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          theme_preference?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      property_captures: {
        Row: {
          approval_status: string
          authorization_file_mime_type: string | null
          authorization_file_name: string | null
          authorization_file_path: string | null
          authorization_file_size: number | null
          authorization_link_id: string | null
          broker_id: string
          captured_at: string
          certificate_dossier_id: string | null
          co_broker_ids: string[] | null
          coordinator_broker_id: string | null
          coordinator_name_snapshot: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          fifty_broker_id: string | null
          id: string
          is_fifty: boolean
          notes: string | null
          owner_conflict: boolean
          owner_id: string | null
          property_code: string
          property_value: number
          rejection_reason: string | null
          source_id: string | null
          source_system: string | null
          updated_at: string
        }
        Insert: {
          approval_status?: string
          authorization_file_mime_type?: string | null
          authorization_file_name?: string | null
          authorization_file_path?: string | null
          authorization_file_size?: number | null
          authorization_link_id?: string | null
          broker_id: string
          captured_at?: string
          certificate_dossier_id?: string | null
          co_broker_ids?: string[] | null
          coordinator_broker_id?: string | null
          coordinator_name_snapshot?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          fifty_broker_id?: string | null
          id?: string
          is_fifty?: boolean
          notes?: string | null
          owner_conflict?: boolean
          owner_id?: string | null
          property_code: string
          property_value?: number
          rejection_reason?: string | null
          source_id?: string | null
          source_system?: string | null
          updated_at?: string
        }
        Update: {
          approval_status?: string
          authorization_file_mime_type?: string | null
          authorization_file_name?: string | null
          authorization_file_path?: string | null
          authorization_file_size?: number | null
          authorization_link_id?: string | null
          broker_id?: string
          captured_at?: string
          certificate_dossier_id?: string | null
          co_broker_ids?: string[] | null
          coordinator_broker_id?: string | null
          coordinator_name_snapshot?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          fifty_broker_id?: string | null
          id?: string
          is_fifty?: boolean
          notes?: string | null
          owner_conflict?: boolean
          owner_id?: string | null
          property_code?: string
          property_value?: number
          rejection_reason?: string | null
          source_id?: string | null
          source_system?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_captures_authorization_link_id_fkey"
            columns: ["authorization_link_id"]
            isOneToOne: false
            referencedRelation: "capture_authorization_links"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_captures_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_captures_certificate_dossier_id_fkey"
            columns: ["certificate_dossier_id"]
            isOneToOne: false
            referencedRelation: "certificate_dossiers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_captures_coordinator_broker_id_fkey"
            columns: ["coordinator_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_captures_fifty_broker_id_fkey"
            columns: ["fifty_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_captures_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "capture_owners"
            referencedColumns: ["id"]
          },
        ]
      }
      property_listings: {
        Row: {
          accepts_financing: boolean | null
          active: boolean
          area: number | null
          bathrooms: number | null
          beach_distance_m: number | null
          bedrooms: number | null
          card: string | null
          city: string | null
          code: string
          commercial_name: string | null
          condo_fee: number | null
          construction_status: string | null
          description: string | null
          features: string[]
          furnished: boolean | null
          iptu: number | null
          neighborhood: string | null
          parking: number | null
          photos: string[]
          price: number | null
          property_type: string | null
          region: string | null
          rent_price: number | null
          sea_view: boolean | null
          suites: number | null
          title: string | null
          transaction: string | null
          updated_at: string
          url: string | null
          video_url: string | null
        }
        Insert: {
          accepts_financing?: boolean | null
          active?: boolean
          area?: number | null
          bathrooms?: number | null
          beach_distance_m?: number | null
          bedrooms?: number | null
          card?: string | null
          city?: string | null
          code: string
          commercial_name?: string | null
          condo_fee?: number | null
          construction_status?: string | null
          description?: string | null
          features?: string[]
          furnished?: boolean | null
          iptu?: number | null
          neighborhood?: string | null
          parking?: number | null
          photos?: string[]
          price?: number | null
          property_type?: string | null
          region?: string | null
          rent_price?: number | null
          sea_view?: boolean | null
          suites?: number | null
          title?: string | null
          transaction?: string | null
          updated_at?: string
          url?: string | null
          video_url?: string | null
        }
        Update: {
          accepts_financing?: boolean | null
          active?: boolean
          area?: number | null
          bathrooms?: number | null
          beach_distance_m?: number | null
          bedrooms?: number | null
          card?: string | null
          city?: string | null
          code?: string
          commercial_name?: string | null
          condo_fee?: number | null
          construction_status?: string | null
          description?: string | null
          features?: string[]
          furnished?: boolean | null
          iptu?: number | null
          neighborhood?: string | null
          parking?: number | null
          photos?: string[]
          price?: number | null
          property_type?: string | null
          region?: string | null
          rent_price?: number | null
          sea_view?: boolean | null
          suites?: number | null
          title?: string | null
          transaction?: string | null
          updated_at?: string
          url?: string | null
          video_url?: string | null
        }
        Relationships: []
      }
      purchase_proposal_status_audit: {
        Row: {
          broker_id: string
          changed_at: string
          changed_by: string | null
          id: number
          new_status: string
          previous_status: string | null
          proposal_id: string
        }
        Insert: {
          broker_id: string
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_status: string
          previous_status?: string | null
          proposal_id: string
        }
        Update: {
          broker_id?: string
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_status?: string
          previous_status?: string | null
          proposal_id?: string
        }
        Relationships: []
      }
      purchase_proposals: {
        Row: {
          asking_value: number | null
          attachment_name: string | null
          attachment_path: string | null
          broker_id: string
          buyer_name: string | null
          created_at: string
          created_by: string | null
          down_payment: number | null
          fifty_broker_id: string | null
          id: string
          is_agency_fifty: boolean
          is_fifty: boolean
          lead_document_id: string | null
          lead_id: string | null
          manager_broker_ids: string[]
          notes: string | null
          offered_value: number | null
          payment_terms: string | null
          property_address: string | null
          property_code: string | null
          proposal_date: string
          sale_id: string | null
          seller_name: string | null
          status: string
          updated_at: string
          valid_until: string | null
        }
        Insert: {
          asking_value?: number | null
          attachment_name?: string | null
          attachment_path?: string | null
          broker_id: string
          buyer_name?: string | null
          created_at?: string
          created_by?: string | null
          down_payment?: number | null
          fifty_broker_id?: string | null
          id?: string
          is_agency_fifty?: boolean
          is_fifty?: boolean
          lead_document_id?: string | null
          lead_id?: string | null
          manager_broker_ids?: string[]
          notes?: string | null
          offered_value?: number | null
          payment_terms?: string | null
          property_address?: string | null
          property_code?: string | null
          proposal_date?: string
          sale_id?: string | null
          seller_name?: string | null
          status?: string
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          asking_value?: number | null
          attachment_name?: string | null
          attachment_path?: string | null
          broker_id?: string
          buyer_name?: string | null
          created_at?: string
          created_by?: string | null
          down_payment?: number | null
          fifty_broker_id?: string | null
          id?: string
          is_agency_fifty?: boolean
          is_fifty?: boolean
          lead_document_id?: string | null
          lead_id?: string | null
          manager_broker_ids?: string[]
          notes?: string | null
          offered_value?: number | null
          payment_terms?: string | null
          property_address?: string | null
          property_code?: string | null
          proposal_date?: string
          sale_id?: string | null
          seller_name?: string | null
          status?: string
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_proposals_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_proposals_fifty_broker_id_fkey"
            columns: ["fifty_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_proposals_lead_document_id_fkey"
            columns: ["lead_document_id"]
            isOneToOne: false
            referencedRelation: "lead_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_proposals_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_proposals_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_proposals_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "team_sales"
            referencedColumns: ["id"]
          },
        ]
      }
      push_deliveries: {
        Row: {
          event_key: string
          id: string
          sent_at: string
          user_id: string
        }
        Insert: {
          event_key: string
          id?: string
          sent_at?: string
          user_id: string
        }
        Update: {
          event_key?: string
          id?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      ranking_prize_events: {
        Row: {
          action: string
          actor: string
          category: string
          details: Json
          id: string
          month: number
          occurred_at: string
          year: number
        }
        Insert: {
          action: string
          actor: string
          category: string
          details?: Json
          id?: string
          month: number
          occurred_at?: string
          year: number
        }
        Update: {
          action?: string
          actor?: string
          category?: string
          details?: Json
          id?: string
          month?: number
          occurred_at?: string
          year?: number
        }
        Relationships: []
      }
      ranking_prize_snapshots: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          category: string
          created_at: string
          description: string | null
          month: number
          received_at: string | null
          received_by: string | null
          simulation: Json
          status: string
          updated_at: string
          usage_date: string | null
          year: number
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          category: string
          created_at?: string
          description?: string | null
          month: number
          received_at?: string | null
          received_by?: string | null
          simulation: Json
          status?: string
          updated_at?: string
          usage_date?: string | null
          year: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          category?: string
          created_at?: string
          description?: string | null
          month?: number
          received_at?: string | null
          received_by?: string | null
          simulation?: Json
          status?: string
          updated_at?: string
          usage_date?: string | null
          year?: number
        }
        Relationships: []
      }
      rbac_audit_log: {
        Row: {
          action: string
          actor: string | null
          at: string
          detail: Json
          id: string
          target_broker: string | null
          target_user: string | null
        }
        Insert: {
          action: string
          actor?: string | null
          at?: string
          detail?: Json
          id?: string
          target_broker?: string | null
          target_user?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          at?: string
          detail?: Json
          id?: string
          target_broker?: string | null
          target_user?: string | null
        }
        Relationships: []
      }
      rbac_role_pages: {
        Row: {
          can_manage: boolean
          page_key: string
          role: string
          scope: string
        }
        Insert: {
          can_manage?: boolean
          page_key: string
          role: string
          scope?: string
        }
        Update: {
          can_manage?: boolean
          page_key?: string
          role?: string
          scope?: string
        }
        Relationships: []
      }
      rentals: {
        Row: {
          administration: string | null
          broker_id: string
          captor_broker_ids: string[]
          captor_self: boolean | null
          commission_amount: number | null
          contract_date: string
          contract_name: string | null
          contract_path: string | null
          created_at: string
          created_by: string | null
          id: string
          lead_document_id: string | null
          lead_id: string | null
          manager_broker_ids: string[]
          notes: string | null
          partner_broker_ids: string[]
          property_code: string
          rent_value: number
          source_id: string | null
          source_system: string | null
          status: string
          tenant_name: string | null
          updated_at: string
        }
        Insert: {
          administration?: string | null
          broker_id: string
          captor_broker_ids?: string[]
          captor_self?: boolean | null
          commission_amount?: number | null
          contract_date: string
          contract_name?: string | null
          contract_path?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          lead_document_id?: string | null
          lead_id?: string | null
          manager_broker_ids?: string[]
          notes?: string | null
          partner_broker_ids?: string[]
          property_code: string
          rent_value: number
          source_id?: string | null
          source_system?: string | null
          status?: string
          tenant_name?: string | null
          updated_at?: string
        }
        Update: {
          administration?: string | null
          broker_id?: string
          captor_broker_ids?: string[]
          captor_self?: boolean | null
          commission_amount?: number | null
          contract_date?: string
          contract_name?: string | null
          contract_path?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          lead_document_id?: string | null
          lead_id?: string | null
          manager_broker_ids?: string[]
          notes?: string | null
          partner_broker_ids?: string[]
          property_code?: string
          rent_value?: number
          source_id?: string | null
          source_system?: string | null
          status?: string
          tenant_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rentals_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rentals_lead_document_id_fkey"
            columns: ["lead_document_id"]
            isOneToOne: false
            referencedRelation: "lead_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rentals_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_alert_acks: {
        Row: {
          created_at: string
          kind: string
          sale_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          kind: string
          sale_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          kind?: string
          sale_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sale_alert_acks_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_alert_acks_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "team_sales"
            referencedColumns: ["id"]
          },
        ]
      }
      sales: {
        Row: {
          broker_id: string
          buyer_name: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          captor_broker_ids: string[]
          capture_id: string | null
          commission_amount: number | null
          commission_due_date: string | null
          commission_pct: number | null
          contract_name: string | null
          contract_path: string | null
          coordinator_broker_id: string | null
          coordinator_name_snapshot: string | null
          coordinator_overridden: boolean
          coordinator_override_reason: string | null
          created_at: string
          distrato_date: string | null
          fifty_broker_id: string | null
          id: string
          is_fifty: boolean
          lead_document_id: string | null
          lead_id: string | null
          manager_broker_ids: string[]
          notes: string | null
          property_address: string | null
          property_code: string
          proposal_date: string | null
          sale_date: string
          sale_value: number
          seller_name: string | null
          seller_partner_ids: string[]
          source_id: string | null
          source_system: string | null
          status: Database["public"]["Enums"]["sale_status"]
          updated_at: string
        }
        Insert: {
          broker_id: string
          buyer_name?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          captor_broker_ids?: string[]
          capture_id?: string | null
          commission_amount?: number | null
          commission_due_date?: string | null
          commission_pct?: number | null
          contract_name?: string | null
          contract_path?: string | null
          coordinator_broker_id?: string | null
          coordinator_name_snapshot?: string | null
          coordinator_overridden?: boolean
          coordinator_override_reason?: string | null
          created_at?: string
          distrato_date?: string | null
          fifty_broker_id?: string | null
          id?: string
          is_fifty?: boolean
          lead_document_id?: string | null
          lead_id?: string | null
          manager_broker_ids?: string[]
          notes?: string | null
          property_address?: string | null
          property_code: string
          proposal_date?: string | null
          sale_date: string
          sale_value: number
          seller_name?: string | null
          seller_partner_ids?: string[]
          source_id?: string | null
          source_system?: string | null
          status?: Database["public"]["Enums"]["sale_status"]
          updated_at?: string
        }
        Update: {
          broker_id?: string
          buyer_name?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          captor_broker_ids?: string[]
          capture_id?: string | null
          commission_amount?: number | null
          commission_due_date?: string | null
          commission_pct?: number | null
          contract_name?: string | null
          contract_path?: string | null
          coordinator_broker_id?: string | null
          coordinator_name_snapshot?: string | null
          coordinator_overridden?: boolean
          coordinator_override_reason?: string | null
          created_at?: string
          distrato_date?: string | null
          fifty_broker_id?: string | null
          id?: string
          is_fifty?: boolean
          lead_document_id?: string | null
          lead_id?: string | null
          manager_broker_ids?: string[]
          notes?: string | null
          property_address?: string | null
          property_code?: string
          proposal_date?: string | null
          sale_date?: string
          sale_value?: number
          seller_name?: string | null
          seller_partner_ids?: string[]
          source_id?: string | null
          source_system?: string | null
          status?: Database["public"]["Enums"]["sale_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: false
            referencedRelation: "property_captures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_coordinator_broker_id_fkey"
            columns: ["coordinator_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_fifty_broker_id_fkey"
            columns: ["fifty_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_lead_document_id_fkey"
            columns: ["lead_document_id"]
            isOneToOne: false
            referencedRelation: "lead_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      signup_verifications: {
        Row: {
          attempts: number
          code: string
          created_at: string
          user_id: string
          verified_at: string | null
        }
        Insert: {
          attempts?: number
          code: string
          created_at?: string
          user_id: string
          verified_at?: string | null
        }
        Update: {
          attempts?: number
          code?: string
          created_at?: string
          user_id?: string
          verified_at?: string | null
        }
        Relationships: []
      }
      smart_scan_audit: {
        Row: {
          confidence: number | null
          content_hash: string
          created_at: string
          filled_fields: number
          id: string
          kind: string
          notes_count: number
          reviewed: boolean
          user_id: string
        }
        Insert: {
          confidence?: number | null
          content_hash: string
          created_at?: string
          filled_fields?: number
          id?: string
          kind: string
          notes_count?: number
          reviewed?: boolean
          user_id?: string
        }
        Update: {
          confidence?: number | null
          content_hash?: string
          created_at?: string
          filled_fields?: number
          id?: string
          kind?: string
          notes_count?: number
          reviewed?: boolean
          user_id?: string
        }
        Relationships: []
      }
      system_backups: {
        Row: {
          created_at: string
          error_message: string | null
          finished_at: string | null
          folder: string | null
          id: string
          kind: string
          parts: Json
          status: string
          summary: Json
        }
        Insert: {
          created_at?: string
          error_message?: string | null
          finished_at?: string | null
          folder?: string | null
          id?: string
          kind?: string
          parts?: Json
          status?: string
          summary?: Json
        }
        Update: {
          created_at?: string
          error_message?: string | null
          finished_at?: string | null
          folder?: string | null
          id?: string
          kind?: string
          parts?: Json
          status?: string
          summary?: Json
        }
        Relationships: []
      }
      useful_links: {
        Row: {
          created_at: string
          description: string | null
          id: string
          logo_url: string | null
          position: number
          title: string
          updated_at: string
          url: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          logo_url?: string | null
          position?: number
          title: string
          updated_at?: string
          url: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          logo_url?: string | null
          position?: number
          title?: string
          updated_at?: string
          url?: string
        }
        Relationships: []
      }
      user_onboarding: {
        Row: {
          tutorial_seen_at: string
          user_id: string
        }
        Insert: {
          tutorial_seen_at?: string
          user_id: string
        }
        Update: {
          tutorial_seen_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_page_permissions: {
        Row: {
          can_manage: boolean
          created_at: string
          page_key: string
          updated_at: string
          user_id: string
        }
        Insert: {
          can_manage?: boolean
          created_at?: string
          page_key: string
          updated_at?: string
          user_id: string
        }
        Update: {
          can_manage?: boolean
          created_at?: string
          page_key?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      whatsapp_conversations: {
        Row: {
          bot_replies_day: string | null
          bot_replies_today: number
          contact_name: string | null
          created_at: string
          followup_sent_at: string | null
          handed_off_at: string | null
          id: string
          last_inbound_at: string | null
          last_message_at: string
          lead_id: string | null
          phone: string
          profile: Json
          status: string
        }
        Insert: {
          bot_replies_day?: string | null
          bot_replies_today?: number
          contact_name?: string | null
          created_at?: string
          followup_sent_at?: string | null
          handed_off_at?: string | null
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string
          lead_id?: string | null
          phone: string
          profile?: Json
          status?: string
        }
        Update: {
          bot_replies_day?: string | null
          bot_replies_today?: number
          contact_name?: string | null
          created_at?: string
          followup_sent_at?: string | null
          handed_off_at?: string | null
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string
          lead_id?: string | null
          phone?: string
          profile?: Json
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_conversations_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_messages: {
        Row: {
          author: string
          body: string
          conversation_id: string
          created_at: string
          direction: string
          id: string
          wa_id: string | null
        }
        Insert: {
          author: string
          body: string
          conversation_id: string
          created_at?: string
          direction: string
          id?: string
          wa_id?: string | null
        }
        Update: {
          author?: string
          body?: string
          conversation_id?: string
          created_at?: string
          direction?: string
          id?: string
          wa_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_routing_events: {
        Row: {
          actor: string | null
          conversation_id: string
          created_at: string
          detail: string | null
          event: string
          from_status: string | null
          id: string
          source: string
          to_status: string | null
        }
        Insert: {
          actor?: string | null
          conversation_id: string
          created_at?: string
          detail?: string | null
          event: string
          from_status?: string | null
          id?: string
          source: string
          to_status?: string | null
        }
        Update: {
          actor?: string | null
          conversation_id?: string
          created_at?: string
          detail?: string | null
          event?: string
          from_status?: string | null
          id?: string
          source?: string
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_routing_events_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      team_rentals: {
        Row: {
          administration: string | null
          broker_id: string | null
          contract_date: string | null
          created_at: string | null
          id: string | null
          notes: string | null
          partner_broker_ids: string[] | null
          property_code: string | null
          rent_value: number | null
          source_id: string | null
          source_system: string | null
          status: string | null
          tenant_name: string | null
          updated_at: string | null
        }
        Insert: {
          administration?: string | null
          broker_id?: string | null
          contract_date?: string | null
          created_at?: string | null
          id?: string | null
          notes?: string | null
          partner_broker_ids?: string[] | null
          property_code?: string | null
          rent_value?: number | null
          source_id?: string | null
          source_system?: string | null
          status?: string | null
          tenant_name?: string | null
          updated_at?: string | null
        }
        Update: {
          administration?: string | null
          broker_id?: string | null
          contract_date?: string | null
          created_at?: string | null
          id?: string | null
          notes?: string | null
          partner_broker_ids?: string[] | null
          property_code?: string | null
          rent_value?: number | null
          source_id?: string | null
          source_system?: string | null
          status?: string | null
          tenant_name?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rentals_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      team_sales: {
        Row: {
          broker_id: string | null
          buyer_name: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          capture_id: string | null
          created_at: string | null
          distrato_date: string | null
          fifty_broker_id: string | null
          id: string | null
          is_fifty: boolean | null
          notes: string | null
          property_address: string | null
          property_code: string | null
          proposal_date: string | null
          sale_date: string | null
          sale_value: number | null
          seller_name: string | null
          seller_partner_ids: string[] | null
          source_id: string | null
          source_system: string | null
          status: Database["public"]["Enums"]["sale_status"] | null
          updated_at: string | null
        }
        Insert: {
          broker_id?: string | null
          buyer_name?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          capture_id?: string | null
          created_at?: string | null
          distrato_date?: string | null
          fifty_broker_id?: string | null
          id?: string | null
          is_fifty?: boolean | null
          notes?: string | null
          property_address?: string | null
          property_code?: string | null
          proposal_date?: string | null
          sale_date?: string | null
          sale_value?: number | null
          seller_name?: string | null
          seller_partner_ids?: string[] | null
          source_id?: string | null
          source_system?: string | null
          status?: Database["public"]["Enums"]["sale_status"] | null
          updated_at?: string | null
        }
        Update: {
          broker_id?: string | null
          buyer_name?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          capture_id?: string | null
          created_at?: string | null
          distrato_date?: string | null
          fifty_broker_id?: string | null
          id?: string | null
          is_fifty?: boolean | null
          notes?: string | null
          property_address?: string | null
          property_code?: string | null
          proposal_date?: string | null
          sale_date?: string | null
          sale_value?: number | null
          seller_name?: string | null
          seller_partner_ids?: string[] | null
          source_id?: string | null
          source_system?: string | null
          status?: Database["public"]["Enums"]["sale_status"] | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: false
            referencedRelation: "property_captures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_fifty_broker_id_fkey"
            columns: ["fifty_broker_id"]
            isOneToOne: false
            referencedRelation: "brokers"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      _draw_attendance_order_core: {
        Args: { _day_id: string }
        Returns: undefined
      }
      _generate_attendance_order_core: {
        Args: { _broker_ids: string[]; _created_by: string }
        Returns: string
      }
      admin_delete_broker: { Args: { _broker_id: string }; Returns: Json }
      admin_delete_user: { Args: { _user_id: string }; Returns: undefined }
      assign_capture_authorization_property_code: {
        Args: { _link_id: string; _property_code: string }
        Returns: string
      }
      assign_leads: {
        Args: { _broker_id: string; _lead_ids: string[] }
        Returns: number
      }
      attendance_local_date: { Args: never; Returns: string }
      attendance_monthly_report_json: {
        Args: { _month: number; _year: number }
        Returns: Json
      }
      authorize_financial_payment: {
        Args: { _sale_id: string }
        Returns: string
      }
      auto_draw_attendance_if_due: { Args: never; Returns: undefined }
      backup_extra_catalog: { Args: never; Returns: Json }
      backup_list_tables: { Args: never; Returns: string[] }
      backup_table_counts: { Args: never; Returns: Json }
      backup_table_page: {
        Args: { _limit: number; _offset: number; _table: string }
        Returns: Json
      }
      broker_lead_integrations_overview: {
        Args: never
        Returns: {
          broker_id: string
          broker_name: string
          enabled: boolean
          last_error: string
          last_received_at: string
          received_count: number
          source: string
        }[]
      }
      broker_signature_link_allows_path: {
        Args: { _name: string }
        Returns: boolean
      }
      can_access_capture_owner: {
        Args: { _capture_id: string }
        Returns: boolean
      }
      can_access_certificate_dossier: {
        Args: { _dossier_id: string }
        Returns: boolean
      }
      can_decide_capture: {
        Args: { _broker_id: string; _fifty_broker_id?: string }
        Returns: boolean
      }
      cancel_capture_authorization_link: {
        Args: { _link_id: string }
        Returns: boolean
      }
      capture_approval_push_targets: {
        Args: never
        Returns: {
          broker_name: string
          capture_id: string
          event: string
          property_code: string
          reason: string
          status: string
          user_id: string
        }[]
      }
      checkin_attendance_kiosk: {
        Args: { _broker_id: string; _password: string }
        Returns: boolean
      }
      claim_my_festa_champions_alert: { Args: never; Returns: Json }
      close_expired_attendance_days: { Args: never; Returns: number }
      commercial_competence: { Args: { _occurred_on: string }; Returns: string }
      confirm_lead_document_review: {
        Args: { _document_id: string; _reviewed: Json }
        Returns: Json
      }
      create_broker_signature_link: {
        Args: { _broker_id: string }
        Returns: string
      }
      create_capture_authorization_link:
        | {
            Args: { _seller_broker_id: string; _seller_name: string }
            Returns: string
          }
        | {
            Args: {
              _co_broker_ids?: string[]
              _seller_broker_id: string
              _seller_name: string
            }
            Returns: string
          }
      current_broker_id: { Args: never; Returns: string }
      dashboard_company_ticket_average: {
        Args: { _month?: number; _year: number }
        Returns: number
      }
      dashboard_top_three_sales: {
        Args: { _month?: number; _year: number }
        Returns: {
          broker_id: string
          broker_name: string
          ranking_position: number
        }[]
      }
      decide_attendance_status_request: {
        Args: { _approve: boolean; _reason?: string; _request_id: string }
        Returns: string
      }
      decide_capture: {
        Args: { _capture_id: string; _decision: string; _reason?: string }
        Returns: Json
      }
      decide_captures_batch: {
        Args: { _capture_ids: string[]; _decision: string; _reason?: string }
        Returns: number
      }
      dismiss_password_reset: { Args: { _id: string }; Returns: undefined }
      distribute_nicole_lead: {
        Args: {
          _broker_id: string
          _confirmed?: boolean
          _lead_id: string
          _reason?: string
        }
        Returns: string
      }
      draw_attendance_order: { Args: { _day_id: string }; Returns: undefined }
      duty_unreported_for_day: {
        Args: { _day: string }
        Returns: {
          broker_id: string
          broker_name: string
          duty_date: string
          location_id: string
          location_name: string
          shift: string
          user_id: string
        }[]
      }
      duty_week_for_download: { Args: never; Returns: Json }
      eligible_capture_coordinators: {
        Args: never
        Returns: {
          id: string
          name: string
        }[]
      }
      ensure_document_library: { Args: never; Returns: undefined }
      esign_attention_list: { Args: never; Returns: Json }
      esign_authenticate: {
        Args: { _code: string; _cpf: string; _token: string }
        Returns: Record<string, unknown>
      }
      esign_can_see: { Args: { _document_id: string }; Returns: boolean }
      esign_cancel_document: {
        Args: { _document_id: string; _reason: string }
        Returns: undefined
      }
      esign_client_agent: { Args: never; Returns: string }
      esign_client_ip: { Args: never; Returns: string }
      esign_create_document: {
        Args: {
          _doc_type: string
          _expires_at: string
          _fields?: Json
          _file_base64: string
          _message: string
          _page_count: number
          _require_rubrica: boolean
          _sha256: string
          _signers: Json
          _signing_order: boolean
          _title: string
        }
        Returns: Json
      }
      esign_delete_document: {
        Args: { _document_id: string }
        Returns: undefined
      }
      esign_digits: { Args: { _value: string }; Returns: string }
      esign_extend_deadline: {
        Args: { _document_id: string; _expires_at: string }
        Returns: undefined
      }
      esign_get_final: {
        Args: { _code: string; _cpf: string; _token: string }
        Returns: Json
      }
      esign_image_ok: {
        Args: { _data: string; _max_chars: number; _min_bytes?: number }
        Returns: boolean
      }
      esign_invalidate_final: {
        Args: { _document_id: string; _reason: string }
        Returns: undefined
      }
      esign_is_staff: { Args: never; Returns: boolean }
      esign_log: {
        Args: {
          _document_id: string
          _event: string
          _meta?: Json
          _signer_id: string
        }
        Returns: undefined
      }
      esign_log_reminder: { Args: { _signer_id: string }; Returns: undefined }
      esign_mask_cpf: { Args: { _value: string }; Returns: string }
      esign_notification_targets: {
        Args: never
        Returns: {
          bucket: string
          detail: string
          document_id: string
          event: string
          title: string
          user_id: string
        }[]
      }
      esign_open: { Args: { _token: string }; Returns: Json }
      esign_rate_blocked: { Args: { _ip: string }; Returns: boolean }
      esign_rate_miss: { Args: { _ip: string }; Returns: undefined }
      esign_refuse: {
        Args: { _code: string; _cpf: string; _reason: string; _token: string }
        Returns: Json
      }
      esign_reissue_signer: { Args: { _signer_id: string }; Returns: Json }
      esign_sha256: { Args: { _value: string }; Returns: string }
      esign_sign: {
        Args: { _code: string; _cpf: string; _payload: Json; _token: string }
        Returns: Json
      }
      esign_signature_level: { Args: { _document_id: string }; Returns: string }
      esign_store_final: {
        Args: { _document_id: string; _file_base64: string; _sha256: string }
        Returns: undefined
      }
      esign_unlock: {
        Args: { _code: string; _cpf: string; _token: string }
        Returns: Json
      }
      esign_update_signer_contact: {
        Args: { _email: string; _phone: string; _signer_id: string }
        Returns: undefined
      }
      esign_valid_cpf: { Args: { _value: string }; Returns: boolean }
      esign_verify: { Args: { _code: string }; Returns: Json }
      esign_verify_hash: { Args: { _sha256: string }; Returns: Json }
      generate_attendance_order: {
        Args: { _broker_ids: string[] }
        Returns: string
      }
      generate_financial_authorization: {
        Args: {
          _captor_broker_2_id?: string
          _captor_broker_id: string
          _commission_pct: number
          _manager_broker_id: string
          _sale_id: string
          _seller_prize_amount?: number
        }
        Returns: string
      }
      get_capture_authorization_conflicts: {
        Args: { _link_id: string }
        Returns: {
          broker_id: string
          broker_name: string
          property_codes: string[]
        }[]
      }
      get_capture_owner_private: {
        Args: { _capture_id: string }
        Returns: {
          consent_date: string
          consent_type: string
          cpf: string
          full_name: string
          marital_status: string
          phone: string
          rg: string
          updated_at: string
        }[]
      }
      get_my_birth_date: { Args: never; Returns: string }
      get_public_broker_signature_link: {
        Args: { _code: string }
        Returns: {
          broker_id: string
          broker_name: string
          expires_at: string
          status: string
        }[]
      }
      get_public_capture_authorization_link: {
        Args: { _id: string }
        Returns: {
          expires_at: string
          id: string
          seller_name: string
          status: string
        }[]
      }
      get_public_meeting_agenda: { Args: { _code: string }; Returns: Json }
      get_today_attendance_snapshot: { Args: never; Returns: Json }
      has_page_access: {
        Args: {
          _page_key: string
          _require_manage?: boolean
          _user_id?: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin: { Args: { _user_id?: string }; Returns: boolean }
      is_developer_mode: { Args: never; Returns: boolean }
      is_eligible_monthly_goal_broker: {
        Args: { _broker_id: string }
        Returns: boolean
      }
      lead_targets: {
        Args: never
        Returns: {
          broker_id: string
          draw_order: number
          in_roleta: boolean
          leads_today: number
          name: string
          open_leads: number
          photo_url: string
          roleta_status: string
        }[]
      }
      link_user_to_broker: {
        Args: { _broker_id: string; _user_id: string }
        Returns: undefined
      }
      log_capture_owner_file_access: {
        Args: { _file_id: string }
        Returns: undefined
      }
      manager_broker_birthdays_today: {
        Args: never
        Returns: {
          birth_date: string
          broker_id: string
          broker_name: string
          photo_url: string
        }[]
      }
      manager_broker_birthdays_upcoming: {
        Args: { _days_ahead?: number }
        Returns: {
          birth_date: string
          broker_id: string
          broker_name: string
          days_until: number
          next_birthday: string
          photo_url: string
        }[]
      }
      manager_broker_detail: {
        Args: { _broker_id: string; _month: number; _year: number }
        Returns: Json
      }
      manager_can_read_proposal_file: {
        Args: { _name: string }
        Returns: boolean
      }
      manager_duty_overview: {
        Args: { _from: string; _to: string }
        Returns: Json
      }
      manager_roulette_stats: {
        Args: { _from: string; _to: string }
        Returns: Json
      }
      manager_team_attendance: {
        Args: { _date: string }
        Returns: {
          broker_id: string
          broker_name: string
          draw_order: number
          photo_url: string
          status: string
          team_id: string
          updated_at: string
        }[]
      }
      manager_team_overview: {
        Args: { _month: number; _year: number }
        Returns: {
          broker_id: string
          broker_name: string
          captures_count: number
          captures_value: number
          manager_broker_id: string
          manager_name: string
          photo_url: string
          presence_days: number
          proposals_count: number
          proposals_value: number
          sales_count: number
          sales_value: number
          team_id: string
          team_name: string
        }[]
      }
      monthly_goal_broker_candidates: {
        Args: never
        Returns: {
          broker_id: string
          broker_name: string
        }[]
      }
      my_developer_access: { Args: never; Returns: Json }
      my_festa_champions_progress: { Args: never; Returns: Json }
      my_financial_results: {
        Args: { _month?: number; _year: number }
        Returns: {
          own_amount: number
          paid_at: string
          payment_id: string
          payment_status: string
          property_code: string
          roles: string[]
          sale_date: string
          sale_id: string
        }[]
      }
      my_financial_role_totals: {
        Args: { _month?: number; _year: number }
        Returns: {
          amount: number
          role: string
        }[]
      }
      my_lead_integrations: {
        Args: { _broker_id?: string }
        Returns: {
          account_email: string
          broker_id: string
          enabled: boolean
          has_secret: boolean
          id: string
          last_error: string
          last_received_at: string
          received_count: number
          source: string
        }[]
      }
      my_page_permissions: {
        Args: never
        Returns: {
          can_manage: boolean
          page_key: string
        }[]
      }
      my_ranking_position: {
        Args: { _month?: number; _year: number }
        Returns: Json
      }
      my_ranking_prize_status: {
        Args: { _month: number; _year: number }
        Returns: {
          amount: number
          category: string
          partner_names: string[]
          received_at: string
          status: string
          usage_date: string
        }[]
      }
      my_receivables_forecast: {
        Args: never
        Returns: {
          broker_id: string
          commission_amount: number
          commission_due_date: string
          commission_pct: number
          fifty_broker_id: string
          id: string
          property_code: string
          sale_value: number
          status: string
        }[]
      }
      nicole_auto_distribute_overdue: { Args: never; Returns: number }
      nicole_distribution_queue: {
        Args: never
        Returns: {
          created_at: string
          lead_id: string
          minutes_waiting: number
          name: string
          phone: string
          property_code: string
          suggested_broker_id: string
          suggested_broker_name: string
          summary: string
          temperature: string
        }[]
      }
      nicole_next_broker: { Args: never; Returns: string }
      nicole_style_report: {
        Args: { p_days?: number }
        Returns: {
          avg_chars: number
          bot_messages: number
          cliche_pct: number
          day: string
          list_pct: number
          long_pct: number
          multi_question_pct: number
        }[]
      }
      normalize_city_address: { Args: { input_value: string }; Returns: string }
      preview_ranking_prize: {
        Args: { _category: string; _month: number; _year: number }
        Returns: Json
      }
      ranking_summary: {
        Args: { _month?: number; _year: number }
        Returns: {
          broker_id: string
          signed_count: number
          signed_vgv: number
        }[]
      }
      rebuild_financial_participant_allocations_for_id: {
        Args: { _payment_id: string }
        Returns: undefined
      }
      refresh_attendance_live_entry: {
        Args: { _entry_id: string }
        Returns: undefined
      }
      regenerate_signup_code: { Args: { _user_id: string }; Returns: string }
      register_financial_payment: {
        Args: {
          _captor_broker_2_id?: string
          _captor_broker_id: string
          _commission_pct: number
          _manager_broker_id: string
          _sale_id: string
          _seller_prize_amount?: number
        }
        Returns: string
      }
      register_sale_distrato: {
        Args: { _date?: string; _reason: string; _sale_id: string }
        Returns: string
      }
      replace_user_page_permissions: {
        Args: { _permissions: Json; _target_user_id: string }
        Returns: undefined
      }
      request_my_attendance_status: {
        Args: { _desired: Database["public"]["Enums"]["attendance_status"] }
        Returns: string
      }
      reset_financial_payment: { Args: { _sale_id: string }; Returns: string }
      resolve_capture_authorization_broker_id: {
        Args: { _created_by: string; _seller_name: string }
        Returns: string
      }
      restore_attendance_entry: {
        Args: { _entry_id: string }
        Returns: undefined
      }
      review_user_access: {
        Args: {
          _assigned_role: string
          _decision: string
          _target_user_id: string
        }
        Returns: undefined
      }
      safe_date: { Args: { _value: string }; Returns: string }
      safe_uuid: { Args: { _value: string }; Returns: string }
      save_broker_authorization_signature_path: {
        Args: { _broker_id: string; _path: string }
        Returns: undefined
      }
      save_broker_complete: {
        Args: { _broker_id: string; _private: Json; _public: Json }
        Returns: string
      }
      save_broker_style_profile: {
        Args: {
          _broker_id: string
          _conversations: number
          _messages: number
          _metrics: Json
          _samples: string[]
        }
        Returns: undefined
      }
      save_capture_owner_private: {
        Args: {
          _capture_id: string
          _consent_date: string
          _consent_type: string
          _cpf: string
          _full_name: string
          _marital_status: string
          _phone: string
          _rg: string
        }
        Returns: undefined
      }
      save_ranking_prize_simulation: {
        Args: { _category: string; _month: number; _year: number }
        Returns: Json
      }
      search_city_property_candidates: {
        Args: {
          p_bairro?: string
          p_limit?: number
          p_logradouro: string
          p_numero: string
        }
        Returns: {
          bairro: string
          complemento: string
          confidence: string
          inscricao: string
          inscricao_codigo: string
          logradouro: string
          logradouro_busca_normalizado: string
          number_distance: number
          numero: string
          numero_busca_digitos: string
          similarity_score: number
          tipo_logradouro: string
        }[]
      }
      set_developer_mode: { Args: { _on: boolean }; Returns: Json }
      set_festa_champions_campaign: {
        Args: { _active?: boolean; _ends_on: string; _starts_on: string }
        Returns: string
      }
      set_lead_integration: {
        Args: {
          _account_email: string
          _enabled: boolean
          _secret: string
          _source: string
        }
        Returns: undefined
      }
      set_my_assistant_hidden: { Args: { _hidden: boolean }; Returns: boolean }
      set_my_assistant_muted: { Args: { _muted: boolean }; Returns: boolean }
      set_my_birth_date: { Args: { _birth_date: string }; Returns: undefined }
      set_my_lead_integration: {
        Args: {
          _account_email: string
          _broker_id?: string
          _enabled: boolean
          _secret: string
          _source: string
        }
        Returns: undefined
      }
      set_my_theme_preference: { Args: { _theme: string }; Returns: string }
      set_ranking_prize_status: {
        Args: {
          _category: string
          _description: string
          _month: number
          _proof?: string
          _target: string
          _usage_date?: string
          _year: number
        }
        Returns: undefined
      }
      set_user_access_role: {
        Args: { _role: string; _target_user_id: string }
        Returns: undefined
      }
      sign_financial_authorization: {
        Args: { _sale_id: string }
        Returns: string
      }
      signup_code_status: { Args: never; Returns: Json }
      submit_broker_signature_link: {
        Args: { _code: string }
        Returns: undefined
      }
      submit_capture_authorization: {
        Args: { _link_id: string; _payload: Json }
        Returns: string
      }
      submit_capture_authorization_by_id: {
        Args: { _link_id: string; _payload: Json }
        Returns: string
      }
      submit_lead_document_extraction: {
        Args: {
          _document_id: string
          _error?: string
          _evidence?: Json
          _fields: Json
          _target_type: string
          _warnings?: Json
        }
        Returns: undefined
      }
      team_birthdays: {
        Args: { _days_ahead?: number }
        Returns: {
          birth_day: number
          birth_month: number
          days_until: number
          display_name: string
          is_me: boolean
          person_key: string
          photo_url: string
        }[]
      }
      toggle_public_meeting_agenda_item: {
        Args: { _code: string; _done: boolean; _item_id: string }
        Returns: boolean
      }
      undo_attendance_draw: { Args: never; Returns: undefined }
      update_attendance_status: {
        Args: {
          _entry_id: string
          _status: Database["public"]["Enums"]["attendance_status"]
        }
        Returns: undefined
      }
      update_attendance_status_kiosk: {
        Args: {
          _entry_id: string
          _status: Database["public"]["Enums"]["attendance_status"]
        }
        Returns: undefined
      }
      update_my_account_avatar: {
        Args: { _avatar_url?: string }
        Returns: undefined
      }
      update_my_display_name: { Args: { _name: string }; Returns: undefined }
      update_my_sale_details: {
        Args: { _patch: Json; _sale_id: string }
        Returns: string
      }
      update_retroactive_goal: {
        Args: {
          _broker_id: string
          _company: boolean
          _month: number
          _reason: string
          _sales_target: number
          _vgv_target: number
          _year: number
        }
        Returns: undefined
      }
      verified_broker_directory: {
        Args: never
        Returns: {
          id: string
          name: string
        }[]
      }
      verified_manager_directory: {
        Args: never
        Returns: {
          id: string
          name: string
        }[]
      }
      verify_signup_code: { Args: { _code: string }; Returns: boolean }
      eleve_approved_broker_id: { Args: never; Returns: string }
      eleve_is_approved_staff: {
        Args: { _roles: string[] }
        Returns: boolean
      }
      eleve_is_gestor: { Args: never; Returns: boolean }
      eleve_is_team_manager: {
        Args: { _manage?: boolean; _page_key: string }
        Returns: boolean
      }
      eleve_leads_director: { Args: never; Returns: boolean }
      eleve_manages_broker: {
        Args: { _broker_id: string }
        Returns: boolean
      }
      eleve_manages_team: { Args: { _team_id: string }; Returns: boolean }
      eleve_my_broker_id: { Args: never; Returns: string }
      eleve_owns_capture_link: {
        Args: { _link_id: string }
        Returns: boolean
      }
      eleve_owns_property_search: {
        Args: { _search_id: string }
        Returns: boolean
      }
      eleve_role: { Args: never; Returns: string }
      eleve_role_can: {
        Args: { _manage?: boolean; _page_key: string }
        Returns: boolean
      }
      eleve_sees_lead_distribution: { Args: never; Returns: boolean }
      eleve_staff_can: {
        Args: { _manage?: boolean; _page_key: string }
        Returns: boolean
      }
      eleve_team_broker_ids: { Args: never; Returns: string[] }
      eleve_verify_backup_cron_token: {
        Args: { _token: string }
        Returns: boolean
      }
      eleve_verify_notifications_cron_token: {
        Args: { _token: string }
        Returns: boolean
      }
      eleve_verify_whatsapp_cron_token: {
        Args: { _token: string }
        Returns: boolean
      }
      eleve_webpush_init_keys: {
        Args: { _private_key: string; _public_key: string }
        Returns: boolean
      }
      eleve_webpush_keys: { Args: never; Returns: Json }
      eleve_webpush_public_key: { Args: never; Returns: string }
      whatsapp_unanswered_conversations: {
        Args: { p_minutes?: number }
        Returns: {
          contact_name: string
          conversation_id: string
          last_inbound_at: string
          minutes_waiting: number
          status: string
        }[]
      }
    }
    Enums: {
      app_role: "admin" | "manager" | "viewer"
      attendance_status:
        | "present"
        | "visit"
        | "service"
        | "absent"
        | "back_soon"
      sale_status: "signed" | "pending_signature" | "cancelled"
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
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
      app_role: ["admin", "manager", "viewer"],
      attendance_status: ["present", "visit", "service", "absent", "back_soon"],
      sale_status: ["signed", "pending_signature", "cancelled"],
    },
  },
} as const
